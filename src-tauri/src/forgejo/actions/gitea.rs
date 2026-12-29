//! Gitea's Actions. A job has a page and a status like Forgejo's, but the API is another,
//! with GitHub's words: how a job ended is its `conclusion`, and `status` says only whether
//! it has. Only someone signed in is answered.
//!
//! Gitea 1.25 and later list a run's jobs, and 1.26 and later give their steps and run them
//! again, once the whole run has finished. From 1.26 a job's page goes by the ids the API
//! has; before, by the run's number and the job's place in it, as Forgejo's does.

use std::collections::BTreeMap;

use serde::Deserialize;
use serde_json::Value;

use super::{JobPage, RawRuns, ask, job_page, on_its_page, page_numbers};
use crate::ci::{Rerun, ended_badly, failed_and_cancelled};
use crate::ci_log::{CheckLog, LogStep, gitea_lines, seconds, stopped_at};
use crate::error::Result;
use crate::forgejo::{Repo, get, send};
use crate::git::Credential;
use crate::github::{CheckState, client};
use crate::requests::Check;

/// The most jobs or runs Gitea lists at once, unless its settings say fewer.
const PAGE: usize = 50;
/// How many pages of runs are looked through for one, past the first: the runs in between
/// may have been deleted, which moves it to an earlier page than its number says.
const MOST_PAGES: usize = 3;

#[derive(Deserialize)]
struct RawJobs {
    #[serde(default)]
    jobs: Vec<RawJob>,
}

#[derive(Deserialize)]
struct RawJob {
    id: u64,
    run_id: u64,
    #[serde(default)]
    html_url: String,
    /// Null on Gitea 1.25.
    #[serde(default)]
    steps: Option<Vec<RawStep>>,
}

#[derive(Deserialize)]
struct RawStep {
    name: String,
    /// "failure", "cancelled", "success" or "skipped", once it has ended.
    #[serde(default)]
    conclusion: Option<String>,
    #[serde(default)]
    status: String,
    #[serde(default)]
    started_at: Option<String>,
    #[serde(default)]
    completed_at: Option<String>,
}

/// How a step went (None: it was skipped).
fn state(step: &RawStep) -> Option<CheckState> {
    match step.conclusion.as_deref() {
        Some("success") => Some(CheckState::Success),
        Some("failure") => Some(CheckState::Failure),
        Some("cancelled") => Some(CheckState::Cancelled),
        Some("skipped") => None,
        _ if step.status == "completed" => None,
        _ => Some(CheckState::Pending),
    }
}

/// What it takes to ask the server.
struct Server<'a> {
    client: reqwest::Client,
    repo: &'a Repo,
    sign_in: Option<&'a Credential>,
}

impl<'a> Server<'a> {
    fn new(repo: &'a Repo, sign_in: Option<&'a Credential>) -> Result<Self> {
        Ok(Server {
            client: client()?,
            repo,
            sign_in,
        })
    }

    async fn ask<T: serde::de::DeserializeOwned>(&self, path: &str) -> Result<Option<T>> {
        ask(&self.client, self.repo, self.sign_in, path).await
    }

    /// The job whose page is `page`. The page's numbers are the API's ids or not, so a job is
    /// only taken for it when its own page has the same ones.
    async fn job(&self, page: JobPage) -> Result<Option<RawJob>> {
        let by_id: Option<RawJob> = self.ask(&format!("jobs/{}", page.job)).await?;
        if let Some(job) = by_id
            && page_numbers(&job.html_url) == Some(page)
        {
            return Ok(Some(job));
        }
        let Some(run) = self.run_numbered(page.run).await? else {
            return Ok(None);
        };
        let listed: Option<RawJobs> = self.ask(&format!("runs/{run}/jobs?limit={PAGE}")).await?;
        Ok(listed.and_then(|listed| listed.jobs.into_iter().nth(page.job)))
    }

    /// The id of the repository's run with this number. Gitea lists runs newest first, and
    /// can't be asked for one by its number.
    async fn run_numbered(&self, number: u64) -> Result<Option<u64>> {
        let mut at = 1;
        for _ in 0..=MOST_PAGES {
            let path = format!("runs?limit={PAGE}&page={at}");
            let Some(RawRuns { workflow_runs }) = self.ask(&path).await? else {
                return Ok(None);
            };
            if let Some(run) = workflow_runs.iter().find(|run| run.run_number == number) {
                return Ok(Some(run.id));
            }
            let newest = workflow_runs.first().map_or(0, |run| run.run_number);
            let next = if at == 1 {
                // At most as many runs as numbers between them are before it.
                let before = usize::try_from(newest.saturating_sub(number)).unwrap_or(usize::MAX);
                before / workflow_runs.len().max(1) + 1
            } else {
                // Not that far down after all: runs were deleted.
                at - 1
            };
            if next <= 1 {
                return Ok(None);
            }
            at = next;
        }
        Ok(None)
    }
}

/// Check `url`'s job: its steps, and the end of the log of the step it stopped at, or of the
/// whole job's where its steps aren't known.
pub(super) async fn log(
    repo: &Repo,
    sign_in: Option<&Credential>,
    page: JobPage,
    can_rerun: bool,
) -> Result<CheckLog> {
    let site = repo.site();
    if sign_in.is_none() {
        return Ok(CheckLog {
            missing: Some(format!(
                "Sign in to {site} (Settings, Accounts) to see its log."
            )),
            ..CheckLog::default()
        });
    }
    let server = Server::new(repo, sign_in)?;
    let Some(job) = server.job(page).await? else {
        return Ok(on_its_page(repo));
    };
    let steps: Vec<LogStep> = job
        .steps
        .unwrap_or_default()
        .into_iter()
        .map(|step| LogStep {
            state: state(&step),
            name: step.name,
            started_at: step.started_at,
            finished_at: step.completed_at,
        })
        .collect();
    let stopped = stopped_at(&steps);
    let step = stopped.map(|step| step.name.clone());
    // The log is the whole job's: the step's part of it is told by when its lines were written.
    let window = stopped.and_then(|step| {
        let from = seconds(step.started_at.as_deref()?)?;
        let to = seconds(step.finished_at.as_deref()?)?;
        (from <= to).then_some((from, to))
    });
    let address = format!("{}/actions/jobs/{}/logs", repo.api(), job.id);
    let answer = get(&server.client, repo, &address, sign_in).await?;
    let given = answer.status().is_success();
    let text = answer
        .text()
        .await
        .map_err(|e| format!("Couldn't read the log ({e})"))?;
    let (lines, cut) = if given {
        gitea_lines(&text, window)
    } else {
        (Vec::new(), false)
    };
    let missing = if !lines.is_empty() {
        None
    } else if given {
        Some("Its log is empty.".to_owned())
    } else if text.contains("job not started") {
        Some("It never started, so it has no log.".to_owned())
    } else if text.contains("cleaned up") {
        Some(format!(
            "{site} didn't give its log: it may be too old to keep."
        ))
    } else {
        Some(format!("{site} has no log of it."))
    };
    Ok(CheckLog {
        steps,
        step,
        lines,
        cut,
        missing,
        can_rerun,
        ..CheckLog::default()
    })
}

/// What Gitea answers when asked to run a job of a run again while any of the run's jobs is
/// still running.
const UNFINISHED: &str = "run is not done";

/// Ask for `path` of a run to run again: whether it does, which it doesn't until the whole
/// run has finished.
async fn run_again(repo: &Repo, sign_in: &Credential, path: &str, doing: &str) -> Result<bool> {
    let url = format!("{}/actions/{path}", repo.api());
    let post = reqwest::Method::POST;
    match send(repo, sign_in, post, &url, Value::Null, doing).await {
        Ok(_) => Ok(true),
        Err(refused) if refused.to_string().contains(UNFINISHED) => Ok(false),
        Err(refused) => Err(refused),
    }
}

/// Run the job whose page is `page` again, and the jobs that wait for it, as Gitea does.
pub(super) async fn rerun(repo: &Repo, sign_in: &Credential, page: JobPage) -> Result<()> {
    let job = Server::new(repo, Some(sign_in))?
        .job(page)
        .await?
        .ok_or_else(|| format!("{} didn't find that job.", repo.site()))?;
    let path = format!("runs/{}/jobs/{}/rerun", job.run_id, job.id);
    if run_again(repo, sign_in, &path, "run it again").await? {
        return Ok(());
    }
    Err(format!(
        "{} can't run it again yet: its workflow is still running.",
        repo.site()
    )
    .into())
}

/// A failed or cancelled job of each run that `checks` have one of, by the number on the
/// run's page, with whether any of its jobs failed, and whether any were cancelled.
fn runs_to_rerun(repo: &Repo, checks: &[Check]) -> BTreeMap<u64, (JobPage, bool, bool)> {
    let mut runs = BTreeMap::new();
    for check in checks.iter().filter(|check| ended_badly(check.state)) {
        let Some(page) = check.url.as_deref().and_then(|url| job_page(repo, url)) else {
            continue;
        };
        let (failed, cancelled) = failed_and_cancelled([check.state]);
        let run = runs.entry(page.run).or_insert((page, false, false));
        run.1 |= failed;
        run.2 |= cancelled;
    }
    runs
}

/// Run the failed and cancelled jobs of `checks`' runs again. The runs that haven't finished
/// are left as they are; when that's all of them, it says so.
pub(super) async fn rerun_failed(
    repo: &Repo,
    sign_in: &Credential,
    checks: &[Check],
) -> Result<Rerun> {
    let server = Server::new(repo, Some(sign_in))?;
    let mut rerun = Rerun::default();
    let mut unfinished = false;
    for (page, failed, cancelled) in runs_to_rerun(repo, checks).into_values() {
        let Some(job) = server.job(page).await? else {
            continue;
        };
        let path = format!("runs/{}/rerun-failed-jobs", job.run_id);
        if run_again(repo, sign_in, &path, "run them again").await? {
            rerun.add(failed, cancelled);
        } else {
            unfinished = true;
        }
    }
    if unfinished && rerun.runs == 0 {
        return Err(format!(
            "{} can't run them again yet: their workflow is still running.",
            repo.site()
        )
        .into());
    }
    Ok(rerun)
}
