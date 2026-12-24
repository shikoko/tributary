//! CI for any commit, not only a pull request's: each commit's overall state (for a dot in
//! the list), a commit's checks or jobs in full, and re-running the failed and cancelled
//! ones, on GitHub, GitLab, Bitbucket or a Forgejo server. States are kept a while: finished
//! ones longer than running ones.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use ts_rs::TS;

use crate::error::Result;
use crate::github::{CheckState, Forge};
use crate::requests::Check;
use crate::site::{CheckSite, RepoSite, on_site, site_of};

mod rerun;
mod runs;

pub use rerun::rerun_failed;
pub(crate) use rerun::{Rerun, failed_and_cancelled};
pub use runs::commit_runs;
pub(crate) use runs::pipeline;
pub(crate) use runs::sort_runs;

/// At most this many commits are asked about at once.
const MOST_COMMITS: usize = 60;
/// Without a GitHub token, only this many (each is a request of its own).
pub(crate) const MOST_WITHOUT_TOKEN: usize = 8;

/// A commit's state as last asked (none: it has no CI), and when.
type Answer = (Instant, Option<CheckState>);

/// What's known of each commit, by repository and id.
static KNOWN: Mutex<Option<HashMap<(String, String), Answer>>> = Mutex::new(None);

/// How long an answer holds: running checks change soon, and failed ones may be run
/// again (on the site, or with Re-run failed); passed ones stay passed.
pub(crate) fn holds_for(state: Option<CheckState>) -> Duration {
    match state {
        Some(CheckState::Pending) => Duration::from_secs(45),
        Some(CheckState::Failure) => Duration::from_secs(60),
        // A cancelled one was mostly replaced by a newer run: it stays as it is.
        Some(CheckState::Success | CheckState::Cancelled) => Duration::from_secs(15 * 60),
        None => Duration::from_secs(5 * 60),
    }
}

/// A commit's checks in full.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CommitChecks {
    pub checks: Vec<Check>,
    /// Failed and cancelled ones can be run again from here (signed in, and some failed or
    /// were cancelled).
    pub can_rerun: bool,
    /// "GitHub", "GitLab", or a Forgejo server: "Codeberg", or its name.
    pub site: String,
    /// Which site it is, for what the interface calls things there (a GitLab pipeline's
    /// jobs, a Bitbucket pipeline's steps).
    pub forge: Forge,
    /// The commit's checks on the site.
    pub url: Option<String>,
}

/// A commit's CI run by run, for a graph of each: its GitHub Actions workflow runs, or its
/// latest GitLab pipeline, each with its jobs in groups and which group waits for which.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CommitRuns {
    pub runs: Vec<Run>,
    /// Checks that aren't a run's jobs: other apps' checks, and commit statuses.
    pub others: Vec<Check>,
    /// Failed and cancelled ones can be run again from here (signed in, and some failed or
    /// were cancelled).
    pub can_rerun: bool,
    /// Asked with a token: it can be asked again often, since an unchanged answer costs
    /// nothing then (without one, GitHub allows 60 requests an hour).
    pub signed_in: bool,
    /// "GitHub", "GitLab", or a Forgejo server: "Codeberg", or its name.
    pub site: String,
    /// Which site it is, as for [`CommitChecks`].
    pub forge: Forge,
    /// The commit's checks on the site.
    pub url: Option<String>,
}

/// A workflow run (or a GitLab pipeline).
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    /// Its workflow's name, like "Build" (or "Pipeline").
    pub name: String,
    /// What started it, like "on push to develop".
    pub trigger: Option<String>,
    /// Its page on the site.
    pub url: Option<String>,
    /// None when it was skipped.
    pub state: Option<CheckState>,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    /// Its jobs, a group for each job of the workflow file (a stage on GitLab), in the
    /// file's order.
    pub groups: Vec<JobGroup>,
}

/// A job of a workflow file (or a GitLab stage) and the jobs it ran as: one, several for a
/// matrix, or none yet while it waits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct JobGroup {
    /// Its id in the workflow file (or the stage's name): what other groups' `needs` say.
    pub key: String,
    /// What to call it: its name without its `${{ }}` expressions, or its id.
    pub name: String,
    /// The keys of the groups it waits for.
    pub needs: Vec<String>,
    /// Its jobs show together, in a box: a matrix, or a stage.
    pub matrix: bool,
    pub jobs: Vec<Job>,
}

/// A job, with how far through its steps it is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub name: String,
    /// None when it was skipped. Pending while queued or running (`started_at` says which).
    pub state: Option<CheckState>,
    pub url: Option<String>,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    /// Steps finished, and in all (both 0 when they aren't known, as on GitLab).
    pub steps_done: u32,
    pub steps: u32,
    /// The step it's on while it runs.
    pub step: Option<String>,
    /// Why it stopped when it was cancelled without anyone cancelling it: it ran out of time,
    /// or no machine was free to run it.
    pub why: Option<String>,
}

/// The CI state of each of `ids` (full commit ids) that has one.
pub async fn commit_states(path: &Path, ids: Vec<String>) -> Result<HashMap<String, CheckState>> {
    let repo = path.to_string_lossy().into_owned();
    let ids: Vec<String> = ids.into_iter().take(MOST_COMMITS).collect();
    let now = Instant::now();
    let mut states = HashMap::new();
    let mut wanted = Vec::new();
    {
        let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
        let known = known.get_or_insert_with(HashMap::new);
        for id in ids {
            match known.get(&(repo.clone(), id.clone())) {
                Some((at, state)) if now.duration_since(*at) < holds_for(*state) => {
                    if let Some(state) = state {
                        states.insert(id, *state);
                    }
                }
                _ => wanted.push(id),
            }
        }
    }
    if wanted.is_empty() {
        return Ok(states);
    }
    let site = site_of(path).await?;
    wanted.truncate(on_site!(&site, site => site.most_commits()));
    let found = on_site!(&site, site => site.commit_states(&wanted).await)?;
    let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
    let known = known.get_or_insert_with(HashMap::new);
    for id in wanted {
        let state = found.get(&id).copied();
        known.insert((repo.clone(), id.clone()), (now, state));
        if let Some(state) = state {
            states.insert(id, state);
        }
    }
    Ok(states)
}

/// One state for a list of checks: failed if any did, running if any are, passed if all did.
pub(crate) fn summary(checks: &[Check]) -> Option<CheckState> {
    let states: Vec<CheckState> = checks.iter().filter_map(|check| check.state).collect();
    if states.is_empty() {
        None
    } else if states.contains(&CheckState::Failure) {
        Some(CheckState::Failure)
    } else if states.contains(&CheckState::Pending) {
        Some(CheckState::Pending)
    } else if states.contains(&CheckState::Cancelled) {
        Some(CheckState::Cancelled)
    } else {
        Some(CheckState::Success)
    }
}

/// Commit `id`'s checks (GitHub) or latest pipeline's jobs (GitLab).
pub async fn commit_checks(path: &Path, id: String) -> Result<CommitChecks> {
    let site = site_of(path).await?;
    let (checks, url) = on_site!(&site, site => site.commit_checks(&id).await)?;
    let (name, forge) = on_site!(&site, site => (site.name(), site.forge()));
    // What's seen here is the latest: the dot follows it.
    if let Some(state) = summary(&checks) {
        let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
        known.get_or_insert_with(HashMap::new).insert(
            (path.to_string_lossy().into_owned(), id.clone()),
            (Instant::now(), Some(state)),
        );
    }
    let to_rerun = on_site!(&site, site => checks.iter().any(|check| {
        ended_badly(check.state) && site.runs_again_check(check)
    }));
    let can_rerun = to_rerun && on_site!(&site, site => site.runs_again().await);
    Ok(CommitChecks {
        checks,
        can_rerun,
        site: name,
        forge,
        url,
    })
}

/// Whether a check failed or was cancelled: what can be run again.
pub(crate) fn ended_badly(state: Option<CheckState>) -> bool {
    matches!(state, Some(CheckState::Failure | CheckState::Cancelled))
}

/// Forget what's known of commit `id`'s CI, to ask afresh: it's running again.
fn forget(path: &Path, id: &str) {
    if let Some(known) = KNOWN.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        known.remove(&(path.to_string_lossy().into_owned(), id.to_owned()));
    }
}

/// Forget what's known of the repository's commits' CI, to ask afresh: a job is running again.
pub(crate) fn forget_states(path: &Path) {
    let repo = path.to_string_lossy();
    if let Some(known) = KNOWN.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        known.retain(|(of, _), _| *of != repo);
    }
}

#[cfg(test)]
mod tests;
