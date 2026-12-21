//! CI for any commit, not only a pull request's: each commit's overall state (for a dot in
//! the list), a commit's checks or jobs in full, and re-running the failed and cancelled
//! ones, on GitHub, GitLab or Bitbucket. States are kept a while: finished ones longer than
//! running ones.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use ts_rs::TS;

use crate::bitbucket::site::BitbucketSite;
use crate::error::Result;
use crate::forgejo::site::ForgejoSite;
use crate::github::site::GitHubSite;
use crate::github::{CheckState, Forge};
use crate::gitlab::site::GitLabSite;
use crate::requests::Check;
use crate::site::{Site, site_of};

mod rerun;
mod runs;

pub use rerun::rerun_failed;
pub(crate) use rerun::{Rerun, failed_and_cancelled};
pub use runs::commit_runs;

/// At most this many commits are asked about at once.
const MOST_COMMITS: usize = 60;
/// Without a GitHub token, only this many (each is a request of its own).
const MOST_WITHOUT_TOKEN: usize = 8;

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
    let found: HashMap<String, CheckState> = match site_of(path).await? {
        Site::GitHub(GitHubSite {
            full_name,
            token: Some(token),
            ..
        }) => crate::github::ci::commit_states(&full_name, &token, &wanted).await,
        Site::GitHub(GitHubSite {
            full_name,
            token: None,
            ..
        }) => {
            wanted.truncate(MOST_WITHOUT_TOKEN);
            let client = crate::github::client()?;
            let mut found = HashMap::new();
            for id in &wanted {
                let checks =
                    crate::github::pulls::commit_checks(&client, &full_name, None, id).await;
                if let Some(state) = summary(&checks) {
                    found.insert(id.clone(), state);
                }
            }
            found
        }
        Site::GitLab(GitLabSite { project, token }) => {
            crate::gitlab::ci::commit_states(&project, token.as_deref(), &wanted)
                .await
                .into_iter()
                .collect()
        }
        Site::Forgejo(ForgejoSite { repo, sign_in }) => {
            if sign_in.is_none() {
                wanted.truncate(MOST_WITHOUT_TOKEN);
            }
            crate::forgejo::ci::commit_states(&repo, sign_in.as_ref(), &wanted)
                .await
                .into_iter()
                .collect()
        }
        // Bitbucket allows few requests: the newest commits only.
        Site::Bitbucket(BitbucketSite { repo, sign_in }) => {
            wanted.truncate(crate::bitbucket::ci::most_commits(sign_in.is_some()));
            crate::bitbucket::ci::commit_states(&repo, sign_in.as_ref(), &wanted)
                .await
                .into_iter()
                .collect()
        }
    };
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

/// Where commit `id`'s checks are on the site: GitHub's Checks page for it, or the commit's
/// page on Forgejo and Bitbucket, which lists them. None on GitLab, where it's the page of
/// the commit's latest pipeline, which only asking for the pipeline finds.
pub(crate) fn checks_page(site: &Site, id: &str) -> Option<String> {
    match site {
        Site::GitHub(GitHubSite { full_name, .. }) => Some(format!(
            "https://{}/{full_name}/commit/{id}/checks",
            crate::github::HOST
        )),
        Site::GitLab(_) => None,
        Site::Forgejo(ForgejoSite { repo, .. }) => {
            Some(format!("{}/{}/commit/{id}", repo.base, repo.full_name))
        }
        Site::Bitbucket(BitbucketSite { repo, .. }) => {
            Some(format!("{}/commits/{id}", repo.page()))
        }
    }
}

/// Commit `id`'s checks (GitHub) or latest pipeline's jobs (GitLab).
pub async fn commit_checks(path: &Path, id: String) -> Result<CommitChecks> {
    let site = site_of(path).await?;
    let mut url = checks_page(&site, &id);
    let (checks, signed_in, name, forge) = match &site {
        Site::GitHub(GitHubSite {
            full_name, token, ..
        }) => {
            let client = crate::github::client()?;
            (
                crate::github::pulls::commit_checks(&client, full_name, token.as_deref(), &id)
                    .await,
                token.is_some(),
                "GitHub".to_owned(),
                Forge::GitHub,
            )
        }
        Site::GitLab(GitLabSite { project, token }) => {
            let (pipeline, jobs) =
                crate::gitlab::ci::commit_checks(project, token.as_deref(), &id).await;
            url = pipeline;
            (jobs, token.is_some(), "GitLab".to_owned(), Forge::GitLab)
        }
        Site::Forgejo(ForgejoSite { repo, sign_in }) => {
            let client = crate::github::client()?;
            (
                crate::forgejo::ci::commit_checks(&client, repo, sign_in.as_ref(), &id).await,
                // Running Forgejo's jobs again isn't in Tributary yet.
                false,
                repo.site(),
                Forge::Forgejo,
            )
        }
        Site::Bitbucket(BitbucketSite { repo, sign_in }) => {
            let client = crate::bitbucket::client()?;
            let checks =
                crate::bitbucket::ci::commit_checks(&client, repo, sign_in.as_ref(), &id).await;
            // Only Pipelines' builds can be run again from here, not other servers'.
            let pipelines_stopped = checks.iter().any(|check| {
                crate::bitbucket::pipelines::from_pipelines(check)
                    && matches!(
                        check.state,
                        Some(CheckState::Failure | CheckState::Cancelled)
                    )
            });
            (
                checks,
                sign_in.is_some() && pipelines_stopped,
                crate::bitbucket::SITE.to_owned(),
                Forge::Bitbucket,
            )
        }
    };
    // What's seen here is the latest: the dot follows it.
    if let Some(state) = summary(&checks) {
        let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
        known.get_or_insert_with(HashMap::new).insert(
            (path.to_string_lossy().into_owned(), id.clone()),
            (Instant::now(), Some(state)),
        );
    }
    let can_rerun = signed_in
        && checks.iter().any(|check| {
            matches!(
                check.state,
                Some(CheckState::Failure | CheckState::Cancelled)
            )
        });
    Ok(CommitChecks {
        checks,
        can_rerun,
        site: name,
        forge,
        url,
    })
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
