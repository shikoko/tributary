//! Forgejo Actions on a server: why a job failed (its steps, and the log of the one it
//! stopped at) and running a commit's failed and cancelled jobs again.
//!
//! A commit's statuses link to each job's page, which goes by the run's number in the
//! repository and the job's place in the run; the API goes by ids of its own. So a run is
//! found by its number, and its jobs are listed to find the one. Forgejo 16 and later list a
//! run's jobs and give their logs; 17 and later give their steps too, and run them again.
//! On older servers, a job's page is what there is. Gitea's Actions have another API: what's
//! asked of it is in `gitea`. A commit's runs, for a graph of each, are in `runs`.

mod gitea;
mod runs;

use std::collections::BTreeSet;

use serde::Deserialize;
use serde::de::DeserializeOwned;

use super::servers::{self, Version};
use super::{Repo, get, send};
use crate::ci::{Rerun, ended_badly, failed_and_cancelled};
use crate::ci_log::{CheckLog, LogStep, elsewhere, forgejo_lines};
use crate::error::Result;
use crate::git::Credential;
use crate::github::{CheckState, client};
use crate::requests::Check;
use crate::said::said;

pub(crate) use runs::commit_runs;

/// The first version of Forgejo that runs jobs again when asked through its API.
const RUNS_AGAIN: u32 = 17;
/// The first version of Gitea that does.
const GITEA_RUNS_AGAIN: (u32, u32) = (1, 26);

#[derive(Deserialize)]
struct RawRuns {
    #[serde(default)]
    workflow_runs: Vec<RawRun>,
}

#[derive(Deserialize)]
struct RawRun {
    id: u64,
    /// Its number in the repository, as its page has it.
    #[serde(default)]
    index_in_repo: u64,
    /// The same, as Gitea calls it.
    #[serde(default)]
    run_number: u64,
    /// Its workflow file, like "checks.yml".
    #[serde(default)]
    workflow_id: String,
    /// "push", "pull_request", "schedule" and so on.
    #[serde(default)]
    trigger_event: String,
    /// The branch or tag it's for, or the pull request, like "#3".
    #[serde(default)]
    prettyref: String,
    #[serde(default)]
    commit_sha: String,
    /// In the same words as a job's.
    #[serde(default)]
    status: String,
    #[serde(default)]
    started: Option<String>,
    #[serde(default)]
    stopped: Option<String>,
}

#[derive(Deserialize)]
struct RawJob {
    id: u64,
    #[serde(default)]
    name: String,
    /// The ids of the jobs it waits for (those in another workflow file as `NAMESPACE` in
    /// `runs/jobs.rs` says).
    #[serde(default)]
    needs: Option<Vec<String>>,
    /// "waiting", "running", "blocked", "success", "failure", "cancelled" or "skipped".
    #[serde(default)]
    status: String,
    /// Only when the job is asked for by itself, and once a runner took it.
    #[serde(default)]
    steps: Option<Vec<RawStep>>,
}

#[derive(Deserialize)]
struct RawStep {
    /// Its place in the job, "Set up job" being 0: what its log is asked for by.
    number: u64,
    name: String,
    #[serde(default)]
    status: String,
    #[serde(default)]
    started: Option<String>,
    #[serde(default)]
    stopped: Option<String>,
}

/// How a run, a job or a step went, in Forgejo's words (None: it was skipped).
fn state(status: &str) -> Option<CheckState> {
    match status {
        "success" => Some(CheckState::Success),
        "failure" => Some(CheckState::Failure),
        "cancelled" => Some(CheckState::Cancelled),
        "skipped" => None,
        // Waiting, running, or blocked by the jobs it waits for.
        _ => Some(CheckState::Pending),
    }
}

/// A job as its page's address names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct JobPage {
    /// The run's number in the repository (its id, on Gitea 1.26 and later).
    run: u64,
    /// The job's place among the run's jobs, from 0 (its id, on Gitea 1.26 and later).
    job: usize,
}

/// The run and the job in a job's page's address, `…/actions/runs/7/jobs/2`, maybe with the
/// attempt after it.
fn page_numbers(url: &str) -> Option<JobPage> {
    let (_, rest) = url.rsplit_once("/actions/runs/")?;
    let (run, job) = rest.split_once("/jobs/")?;
    let job = job.split(['/', '?', '#']).next()?;
    Some(JobPage {
        run: run.parse().ok()?,
        job: job.parse().ok()?,
    })
}

/// The job whose page `url` is, if it's one of the repository's
/// (`https://codeberg.org/maya/notebook/actions/runs/7/jobs/2`).
fn job_page(repo: &Repo, url: &str) -> Option<JobPage> {
    let rest = url.strip_prefix(&repo.base)?.strip_prefix('/')?;
    let (full_name, rest) = rest.split_at_checked(repo.full_name.len())?;
    if !full_name.eq_ignore_ascii_case(&repo.full_name) {
        return None;
    }
    rest.starts_with("/actions/runs/")
        .then(|| page_numbers(rest))?
}

/// Whether a check is a job of the repository's own Forgejo Actions, not another service's.
pub(crate) fn is_job(repo: &Repo, check: &Check) -> bool {
    check
        .url
        .as_deref()
        .is_some_and(|url| job_page(repo, url).is_some())
}

/// Whether a server of this version runs jobs again when asked.
fn can_run_again(version: Option<Version>) -> bool {
    match version {
        Some(Version::Forgejo(version)) => version >= RUNS_AGAIN,
        Some(Version::Gitea(major, minor)) => (major, minor) >= GITEA_RUNS_AGAIN,
        None => false,
    }
}

/// Whether the server runs jobs again when asked: signed in, on Forgejo 17 or Gitea 1.26, or
/// later.
pub(crate) async fn runs_again(repo: &Repo, sign_in: Option<&Credential>) -> bool {
    sign_in.is_some() && can_run_again(servers::version(repo, sign_in).await)
}

/// Whether the server runs Gitea.
async fn is_gitea(repo: &Repo, sign_in: Option<&Credential>) -> bool {
    matches!(
        servers::version(repo, sign_in).await,
        Some(Version::Gitea(..))
    )
}

/// What `path` in the repository's Actions answers; None when the server doesn't have it (an
/// older one), or doesn't show it.
async fn ask<T: DeserializeOwned>(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    path: &str,
) -> Result<Option<T>> {
    let url = format!("{}/actions/{path}", repo.api());
    let answer = get(client, repo, &url, sign_in).await?;
    if !answer.status().is_success() {
        return Ok(None);
    }
    Ok(answer.json().await.ok())
}

/// The jobs of the run with this number, in the order their pages count them.
async fn jobs_of(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> Result<Option<Vec<RawJob>>> {
    let path = format!("runs?run_number={number}&limit=1");
    let runs: Option<RawRuns> = ask(client, repo, sign_in, &path).await?;
    let run = runs.and_then(|runs| {
        runs.workflow_runs
            .into_iter()
            .find(|run| run.index_in_repo == number)
    });
    match run {
        Some(run) => ask(client, repo, sign_in, &format!("runs/{}/jobs", run.id)).await,
        None => Ok(None),
    }
}

/// The API's id of the job whose page is `page`.
async fn job_id(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    page: JobPage,
) -> Result<Option<u64>> {
    let jobs = jobs_of(client, repo, sign_in, page.run).await?;
    Ok(jobs.and_then(|jobs| jobs.get(page.job).map(|job| job.id)))
}

/// Which of a job's steps it stopped at, by its place: the one that failed, or else the one
/// it was on when it was cancelled. Forgejo marks "Set up job" (the first) cancelled along
/// with the step after it, so it's that one only when no other was cancelled.
fn stopped_in(steps: &[LogStep]) -> Option<usize> {
    let after = |from: usize, state| {
        steps
            .iter()
            .skip(from)
            .position(|step| step.state == Some(state))
            .map(|index| index + from)
    };
    after(0, CheckState::Failure)
        .or_else(|| after(1, CheckState::Cancelled))
        .or_else(|| after(0, CheckState::Cancelled))
}

/// What's said of a job whose log can't be had from here.
fn on_its_page(repo: &Repo) -> CheckLog {
    CheckLog {
        missing: Some(format!("Its log is on {}: open it there.", repo.site())),
        ..CheckLog::default()
    }
}

/// Check `url`'s job: its steps, and the end of the log of the step it stopped at.
pub(crate) async fn log(repo: &Repo, sign_in: Option<&Credential>, url: &str) -> Result<CheckLog> {
    let gitea = is_gitea(repo, sign_in).await;
    let Some(page) = job_page(repo, url) else {
        return Ok(elsewhere(if gitea {
            "Gitea Actions"
        } else {
            "Forgejo Actions"
        }));
    };
    if gitea {
        let can_rerun = runs_again(repo, sign_in).await;
        return gitea::log(repo, sign_in, page, can_rerun).await;
    }
    let client = client()?;
    let Some(id) = job_id(&client, repo, sign_in, page).await? else {
        return Ok(on_its_page(repo));
    };
    let job: Option<RawJob> = ask(&client, repo, sign_in, &format!("jobs/{id}")).await?;
    let never_started = job.as_ref().is_some_and(|job| job.steps.is_none());
    let raw = job.and_then(|job| job.steps).unwrap_or_default();
    let numbers: Vec<u64> = raw.iter().map(|step| step.number).collect();
    let steps: Vec<LogStep> = raw
        .into_iter()
        .map(|step| LogStep {
            state: state(&step.status),
            name: step.name,
            started_at: step.started,
            finished_at: step.stopped,
        })
        .collect();
    let stopped = stopped_in(&steps);
    let step = stopped.map(|index| steps[index].name.clone());
    // That step's part of the log. The whole job's, where its steps aren't known, or the
    // step wrote nothing (a job stopped before it got to one says so at its end).
    let number = stopped.map(|index| numbers[index]);
    let mut lines = Vec::new();
    let mut cut = false;
    let mut missing = None;
    for part in number
        .map(|number| format!("?step={number}"))
        .into_iter()
        .chain([String::new()])
    {
        let address = format!("{}/actions/jobs/{id}/logs{part}", repo.api());
        let answer = get(&client, repo, &address, sign_in).await?;
        let given = answer.status().is_success();
        let text = answer
            .text()
            .await
            .map_err(|e| format!("Couldn't read the log ({e})"))?;
        if given {
            (lines, cut) = forgejo_lines(&text);
        }
        if !lines.is_empty() {
            missing = None;
            break;
        }
        missing = Some(if given {
            "Its log is empty.".to_owned()
        } else if never_started {
            "It never started, so it has no log.".to_owned()
        } else if text.contains("expired") {
            format!(
                "{} didn't give its log: it may be too old to keep.",
                repo.site()
            )
        } else {
            format!("{} has no log of it.", repo.site())
        });
    }
    Ok(CheckLog {
        steps,
        step,
        lines,
        cut,
        missing,
        can_rerun: runs_again(repo, sign_in).await,
        ..CheckLog::default()
    })
}

/// Run job `id` again, and the jobs that wait for it.
async fn run_job(repo: &Repo, sign_in: &Credential, id: u64) -> Result<()> {
    send(
        repo,
        sign_in,
        reqwest::Method::POST,
        &format!("{}/actions/jobs/{id}/rerun", repo.api()),
        serde_json::Value::Null,
        "run it again",
    )
    .await?;
    Ok(())
}

/// Run check `url`'s job again (and the jobs that wait for it, as Forgejo does).
pub(crate) async fn rerun(repo: &Repo, sign_in: &Credential, url: &str) -> Result<String> {
    let page = job_page(repo, url).ok_or("That isn't one of the repository's own jobs.")?;
    if !runs_again(repo, Some(sign_in)).await {
        return Err(said!("failed.cantRunSitesJobAgainYet", site = repo.site()).into());
    }
    if is_gitea(repo, Some(sign_in)).await {
        gitea::rerun(repo, sign_in, page).await?;
    } else {
        let id = job_id(&client()?, repo, Some(sign_in), page)
            .await?
            .ok_or_else(|| format!("{} didn't find that job.", repo.site()))?;
        run_job(repo, sign_in, id).await?;
    }
    Ok("Running the job again".to_owned())
}

/// The numbers of the runs that `checks`' failed and cancelled jobs are in, oldest first.
fn runs_to_rerun(repo: &Repo, checks: &[Check]) -> BTreeSet<u64> {
    checks
        .iter()
        .filter(|check| ended_badly(check.state))
        .filter_map(|check| job_page(repo, check.url.as_deref()?))
        .map(|page| page.run)
        .collect()
}

/// Run commit `sha`'s failed and cancelled jobs again: those of the runs its checks are
/// from. Each job by itself on Forgejo, which only runs one job or the whole run again.
pub(crate) async fn rerun_failed(repo: &Repo, sign_in: &Credential, sha: &str) -> Result<Rerun> {
    if !runs_again(repo, Some(sign_in)).await {
        return Err(said!("failed.cantRunSitesJobsAgainYet", site = repo.site()).into());
    }
    let client = client()?;
    let checks = super::ci::commit_checks(&client, repo, Some(sign_in), sha).await;
    if is_gitea(repo, Some(sign_in)).await {
        return gitea::rerun_failed(repo, sign_in, &checks).await;
    }
    let mut rerun = Rerun::default();
    for number in runs_to_rerun(repo, &checks) {
        let mut jobs = jobs_of(&client, repo, Some(sign_in), number)
            .await?
            .unwrap_or_default();
        let (failed, cancelled) = failed_and_cancelled(jobs.iter().map(|job| state(&job.status)));
        let mut asked = BTreeSet::new();
        // Running a job again runs the ones that wait for it too, so what's left is read
        // again after each.
        while let Some(id) = jobs
            .iter()
            .find(|job| ended_badly(state(&job.status)) && !asked.contains(&job.id))
            .map(|job| job.id)
        {
            run_job(repo, sign_in, id).await?;
            asked.insert(id);
            jobs = jobs_of(&client, repo, Some(sign_in), number)
                .await?
                .unwrap_or_default();
        }
        rerun.add(failed, cancelled);
    }
    Ok(rerun)
}

#[cfg(test)]
mod tests;
