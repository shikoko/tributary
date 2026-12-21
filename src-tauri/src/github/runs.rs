//! A commit's GitHub Actions runs in full, for a graph of each: their jobs (with their steps),
//! grouped by the job of the workflow file each ran for (a matrix job's together), with the
//! jobs each waits for (`needs`), read from the workflow file as it was at the commit.
//!
//! Jobs that wait for others aren't listed by GitHub until they start: the workflow file is
//! what says they're there.

mod workflow_file;

use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use serde::Deserialize;

use super::pulls::{job_state, trigger};
use super::{CheckState, api_request};
use crate::ci::{Job, Run};
use crate::conditional;

pub(crate) use workflow_file::{FileJob, file_jobs, groups};

/// At most this many runs of a commit are shown.
const MOST_RUNS: usize = 20;

#[derive(Deserialize)]
struct RawRuns {
    #[serde(default)]
    workflow_runs: Vec<RawRun>,
}

#[derive(Deserialize)]
struct RawRun {
    id: u64,
    name: Option<String>,
    /// Its workflow file, like ".github/workflows/build.yml" (GitHub's own, like CodeQL's
    /// default setup, have a "dynamic/…" path, with no file to read).
    path: Option<String>,
    event: String,
    head_branch: Option<String>,
    status: Option<String>,
    conclusion: Option<String>,
    html_url: Option<String>,
    run_started_at: Option<String>,
    updated_at: Option<String>,
    workflow_id: u64,
    check_suite_id: u64,
}

#[derive(Deserialize)]
struct RawJobs {
    #[serde(default)]
    jobs: Vec<RawJob>,
}

#[derive(Deserialize)]
struct RawJob {
    /// Its check run's id too, whose annotations say why it stopped.
    #[serde(default)]
    id: u64,
    name: String,
    status: String,
    conclusion: Option<String>,
    html_url: Option<String>,
    started_at: Option<String>,
    completed_at: Option<String>,
    #[serde(default)]
    steps: Vec<RawStep>,
}

#[derive(Deserialize)]
struct RawStep {
    name: String,
    status: String,
}

fn job(raw: RawJob) -> Job {
    let (state, queued) = job_state(&raw.status, raw.conclusion.as_deref());
    let count = |steps: usize| u32::try_from(steps).unwrap_or(u32::MAX);
    Job {
        steps: count(raw.steps.len()),
        steps_done: count(
            raw.steps
                .iter()
                .filter(|step| step.status == "completed")
                .count(),
        ),
        step: raw
            .steps
            .iter()
            .find(|step| step.status == "in_progress")
            .map(|step| step.name.clone()),
        name: raw.name,
        state,
        url: raw.html_url,
        started_at: raw.started_at.filter(|_| !queued),
        finished_at: raw.completed_at,
        why: None,
    }
}

/// Why a job stopped, from what GitHub says on it: it ran out of time (it can't have, a run
/// with no job failed; a failure), or GitHub had no machine free to run it (still cancelled).
pub(crate) fn stopped(messages: &[String]) -> Option<(CheckState, String)> {
    for message in messages {
        if let Some(at) = message.find("exceeded the maximum execution time of ") {
            let rest = &message[at + "exceeded the maximum execution time of ".len()..];
            let minutes: String = rest.chars().take_while(char::is_ascii_digit).collect();
            let said = if minutes.is_empty() {
                "Ran out of time".to_string()
            } else {
                format!("Ran out of time after {minutes} minutes")
            };
            return Some((CheckState::Failure, said));
        }
        if message.contains("was not acquired by Runner") || message.contains("No runner") {
            return Some((
                CheckState::Cancelled,
                "GitHub had no machine free to run it".into(),
            ));
        }
    }
    None
}

#[derive(Deserialize)]
struct Annotation {
    message: String,
}

/// What GitHub says on a job (its check run's annotations).
pub(crate) async fn annotations(
    client: &reqwest::Client,
    full_name: &str,
    token: Option<&str>,
    id: u64,
) -> Vec<String> {
    let url = crate::github::url(&format!(
        "/repos/{full_name}/check-runs/{id}/annotations?per_page=20"
    ));
    match conditional::send(
        &conditional::key(&url, token),
        api_request(client, url, token),
    )
    .await
    {
        Ok(answer) if answer.status.is_success() => {
            serde_json::from_str::<Vec<Annotation>>(&answer.body)
                .map(|all| all.into_iter().map(|each| each.message).collect())
                .unwrap_or_default()
        }
        _ => Vec::new(),
    }
}

/// A finished run's state as its jobs went. GitHub calls a run failed when a job of it was
/// stopped without anyone cancelling it; here, as for a commit (ci.rs), it failed only when a
/// job failed, and a stopped one is cancelled, saying why.
fn as_its_jobs(state: Option<CheckState>, jobs: &[Job]) -> Option<CheckState> {
    if state != Some(CheckState::Failure)
        || jobs.is_empty()
        || jobs
            .iter()
            .any(|job| job.state == Some(CheckState::Failure))
    {
        return state;
    }
    if jobs
        .iter()
        .any(|job| job.state == Some(CheckState::Cancelled))
    {
        Some(CheckState::Cancelled)
    } else {
        state
    }
}

/// When a workflow ran more than once for the commit for the same reason (a pull request's
/// description edited, say), only its latest run is kept, as GitHub goes by that one.
fn latest_runs(mut runs: Vec<RawRun>) -> Vec<RawRun> {
    runs.sort_by_key(|run| std::cmp::Reverse(run.id));
    let mut seen = HashSet::new();
    runs.retain(|run| seen.insert((run.workflow_id, run.event.clone())));
    runs
}

/// A workflow file at a commit: its repository, the commit, and its path.
type FileAt = (String, String, String);

/// Each workflow file's jobs: the file at a commit doesn't change, so it's read once.
static FILES: LazyLock<Mutex<HashMap<FileAt, Vec<FileJob>>>> = LazyLock::new(Default::default);

/// The jobs of the workflow file at `path` as it was at commit `sha` (none when it can't be
/// read, like a dynamic workflow's).
async fn workflow_jobs(
    client: &reqwest::Client,
    full_name: &str,
    token: Option<&str>,
    sha: &str,
    path: &str,
) -> Vec<FileJob> {
    let key = (full_name.to_owned(), sha.to_owned(), path.to_owned());
    if let Some(jobs) = FILES.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
        return jobs.clone();
    }
    let jobs = if path.starts_with(".github/") {
        let url = crate::github::url(&format!("/repos/{full_name}/contents/{path}?ref={sha}"));
        let mut request = client
            .get(url)
            .header("Accept", "application/vnd.github.raw")
            .header("X-GitHub-Api-Version", "2022-11-28");
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        match request.send().await {
            Ok(answer) if answer.status().is_success() => {
                file_jobs(&answer.text().await.unwrap_or_default())
            }
            // Asked again next time: it may have been the network.
            _ => return Vec::new(),
        }
    } else {
        Vec::new()
    };
    let mut files = FILES.lock().unwrap_or_else(|e| e.into_inner());
    if files.len() > 200 {
        files.clear();
    }
    files.insert(key, jobs.clone());
    jobs
}

/// A run's name and what started it. GitHub's own workflows (like CodeQL's default setup)
/// are "dynamic": their run is named for what started it ("Push on develop"), so they're
/// named for their path ("dynamic/github-code-scanning/codeql" is CodeQL).
fn name_and_trigger(
    name: Option<&str>,
    path: Option<&str>,
    event: &str,
    branch: Option<&str>,
) -> (String, Option<String>) {
    let Some(kind) = path.and_then(|path| path.strip_prefix("dynamic/")) else {
        return (
            name.unwrap_or("Workflow").to_owned(),
            Some(trigger(event, branch)),
        );
    };
    let last = kind.rsplit('/').next().unwrap_or(kind);
    let named = match last {
        "codeql" => "CodeQL".to_owned(),
        "dependabot-updates" => "Dependabot".to_owned(),
        other => {
            let words = other.replace('-', " ");
            let mut letters = words.chars();
            letters
                .next()
                .map(|first| first.to_uppercase().chain(letters).collect())
                .unwrap_or_default()
        }
    };
    let started = name
        .and_then(|name| name.strip_prefix("Push on "))
        .map(|branch| format!("on push to {branch}"));
    (named, started)
}

/// Running ones first, then failed ones, then the rest, each by name.
fn order(state: Option<CheckState>) -> u8 {
    match state {
        Some(CheckState::Pending) => 0,
        Some(CheckState::Failure) => 1,
        _ => 2,
    }
}

/// Commit `sha`'s workflow runs with their jobs, and the check suites they are (so the
/// commit's other checks can be told from their jobs). Each run's list of jobs is asked for
/// with its ETag, so asking again while nothing changed costs nothing (signed in).
pub(crate) async fn commit_runs(
    client: &reqwest::Client,
    full_name: &str,
    token: Option<&str>,
    sha: &str,
) -> (Vec<Run>, HashSet<u64>) {
    let url = crate::github::url(&format!(
        "/repos/{full_name}/actions/runs?head_sha={sha}&per_page=100"
    ));
    let raw = match conditional::send(
        &conditional::key(&url, token),
        api_request(client, url, token),
    )
    .await
    {
        Ok(answer) if answer.status.is_success() => serde_json::from_str::<RawRuns>(&answer.body)
            .map(|runs| runs.workflow_runs)
            .unwrap_or_default(),
        _ => Vec::new(),
    };
    let mut runs = Vec::new();
    let mut suites = HashSet::new();
    for run in latest_runs(raw).into_iter().take(MOST_RUNS) {
        suites.insert(run.check_suite_id);
        let url = crate::github::url(&format!(
            "/repos/{full_name}/actions/runs/{}/jobs?per_page=100",
            run.id
        ));
        let raw_jobs: Vec<RawJob> = match conditional::send(
            &conditional::key(&url, token),
            api_request(client, url, token),
        )
        .await
        {
            Ok(answer) if answer.status.is_success() => {
                serde_json::from_str::<RawJobs>(&answer.body)
                    .map(|jobs| jobs.jobs)
                    .unwrap_or_default()
            }
            _ => Vec::new(),
        };
        let ids: Vec<u64> = raw_jobs.iter().map(|raw| raw.id).collect();
        let mut jobs: Vec<Job> = raw_jobs.into_iter().map(job).collect();
        let file = match &run.path {
            Some(path) => workflow_jobs(client, full_name, token, sha, path).await,
            None => Vec::new(),
        };
        let (mut state, _) = job_state(
            run.status.as_deref().unwrap_or("completed"),
            run.conclusion.as_deref(),
        );
        // Failed, with no job failed: some were stopped. What GitHub says on each says why.
        if state == Some(CheckState::Failure)
            && !jobs
                .iter()
                .any(|job| job.state == Some(CheckState::Failure))
        {
            for (job, id) in jobs.iter_mut().zip(&ids) {
                if job.state != Some(CheckState::Cancelled) || *id == 0 {
                    continue;
                }
                if let Some((was, why)) = stopped(&annotations(client, full_name, token, *id).await)
                {
                    job.state = Some(was);
                    job.why = Some(why);
                }
            }
            state = as_its_jobs(state, &jobs);
        }
        let finished = state != Some(CheckState::Pending);
        let (name, trigger) = name_and_trigger(
            run.name.as_deref(),
            run.path.as_deref(),
            &run.event,
            run.head_branch.as_deref(),
        );
        runs.push(Run {
            name,
            trigger,
            url: run.html_url,
            state,
            started_at: run.run_started_at,
            finished_at: run.updated_at.filter(|_| finished),
            groups: groups(&file, jobs),
        });
    }
    runs.sort_by(|a, b| {
        order(a.state)
            .cmp(&order(b.state))
            .then(a.name.cmp(&b.name))
    });
    (runs, suites)
}

#[cfg(test)]
mod tests;
