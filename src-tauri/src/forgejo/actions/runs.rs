//! A commit's Forgejo Actions runs in full, for a graph of each: their jobs, grouped by the
//! job of the workflow file each ran for (a matrix job's together), with the jobs each waits
//! for (`needs`), read from the workflow file as it was at the commit.
//!
//! What a server gives depends on its version. A commit's statuses, on all of them, say how
//! each job of a pushed commit or a pull request went, how long it took, and which run it's
//! in. Forgejo 12 and later list the runs (scheduled ones and those run by hand too) with
//! their workflow files; 16 and later list a run's jobs; 17 and later give a job's steps.

mod jobs;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use jobs::{JobChecks, Jobs, job, steps_say_more};

use super::{RawJob, RawRun, RawRuns, ask, job_page, state};
use crate::ci::{Run, sort_runs, summary};
use crate::ci_log::seconds;
use crate::error::Result;
use crate::forgejo::files::file_at;
use crate::forgejo::{Repo, ci, servers};
use crate::git::Credential;
use crate::github::CheckState;
use crate::github::pulls::trigger;
use crate::github::runs::{FileJob, file_jobs, file_name};
use crate::requests::Check;

/// The first version of Forgejo that lists a repository's runs.
const LISTS_RUNS: u32 = 12;
/// The first that lists a run's jobs.
const LISTS_JOBS: u32 = 16;
/// The first that gives a job's steps, with their times.
const GIVES_STEPS: u32 = 17;

/// At most this many runs of a commit are shown.
const MOST_RUNS: usize = 20;
/// At most this many of a run's jobs are asked about by themselves, for their steps.
const MOST_STEPS: usize = 20;

/// Where Forgejo looks for workflow files: in the first of these folders there is.
const FOLDERS: [&str; 3] = [
    ".forgejo/workflows",
    ".gitea/workflows",
    ".github/workflows",
];

/// What it takes to ask the server, for the requests made at the same time.
#[derive(Clone)]
struct Server {
    client: reqwest::Client,
    repo: Repo,
    sign_in: Option<Credential>,
    /// 0 for Gitea, whose Actions have another API.
    version: u32,
}

impl Server {
    /// What `path` in the repository's Actions answers, if it does.
    async fn ask<T: serde::de::DeserializeOwned>(&self, path: &str) -> Option<T> {
        ask(&self.client, &self.repo, self.sign_in.as_ref(), path)
            .await
            .ok()
            .flatten()
    }

    /// The runs `query` finds.
    async fn runs(&self, query: &str) -> Vec<RawRun> {
        let found: Option<RawRuns> = self.ask(&format!("runs?{query}")).await;
        found.map(|found| found.workflow_runs).unwrap_or_default()
    }

    /// The page of run `number`.
    fn page(&self, number: u64) -> String {
        format!(
            "{}/{}/actions/runs/{number}",
            self.repo.base, self.repo.full_name
        )
    }
}

/// A commit's checks by the run (its number) and the place in it that each is a job of, and
/// those that are other services'.
fn by_run(repo: &Repo, checks: Vec<Check>) -> (BTreeMap<u64, JobChecks>, Vec<Check>) {
    let mut runs: BTreeMap<u64, JobChecks> = BTreeMap::new();
    let mut others = Vec::new();
    for check in checks {
        match check.url.as_deref().and_then(|url| job_page(repo, url)) {
            Some(page) => {
                runs.entry(page.run).or_default().insert(page.job, check);
            }
            None => others.push(check),
        }
    }
    (runs, others)
}

/// When a workflow ran more than once for the commit for the same reason, only its latest
/// run is kept, as the commit's statuses go by that one.
fn latest_runs(mut runs: Vec<RawRun>) -> Vec<RawRun> {
    runs.sort_by_key(|run| std::cmp::Reverse(run.index_in_repo));
    let mut seen = HashSet::new();
    runs.retain(|run| seen.insert((run.workflow_id.clone(), run.trigger_event.clone())));
    runs
}

/// Run `raw`'s jobs: as Forgejo lists them, with the times from `checks`; or on a server that
/// doesn't list them, as `checks` have them.
async fn jobs_of(server: &Server, raw: &RawRun, checks: &JobChecks) -> Jobs {
    let listed: Option<Vec<RawJob>> = if server.version >= LISTS_JOBS {
        server.ask(&format!("runs/{}/jobs", raw.id)).await
    } else {
        None
    };
    let Some(mut listed) = listed.filter(|listed| !listed.is_empty()) else {
        return Jobs::of_checks(checks);
    };
    if server.version >= GIVES_STEPS {
        // How far the running ones are, and when those without a status ran.
        let asked: Vec<_> = listed
            .iter()
            .enumerate()
            .filter(|(place, job)| steps_say_more(job, checks.get(place)))
            .take(MOST_STEPS)
            .map(|(place, job)| {
                let (server, path) = (server.clone(), format!("jobs/{}", job.id));
                let job =
                    tauri::async_runtime::spawn(async move { server.ask::<RawJob>(&path).await });
                (place, job)
            })
            .collect();
        for (place, job) in asked {
            if let Ok(Some(job)) = job.await {
                listed[place] = job;
            }
        }
    }
    let page = |place: usize| format!("{}/jobs/{place}", server.page(raw.index_in_repo));
    let mut found = Jobs::default();
    for (place, each) in listed.iter().enumerate() {
        if each.status == "blocked" {
            found.blocked.insert(page(place));
        }
        found
            .needs
            .insert(page(place), each.needs.clone().unwrap_or_default());
        found.jobs.push(job(
            each,
            checks.get(&place),
            page(place),
            raw.started.as_deref(),
        ));
    }
    found
}

/// A workflow file: its name and its jobs (none when it can't be read).
type Workflow = (Option<String>, Vec<FileJob>);

/// Each workflow file at a commit, by the repository's API, the commit and the file's name:
/// it doesn't change, so it's read once.
static FILES: LazyLock<Mutex<HashMap<[String; 3], Workflow>>> = LazyLock::new(Default::default);

/// Run `raw`'s workflow file, as it was at its commit.
async fn workflow(server: &Server, raw: &RawRun) -> Workflow {
    let key = [
        server.repo.api(),
        raw.commit_sha.clone(),
        raw.workflow_id.clone(),
    ];
    if let Some(known) = FILES.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
        return known.clone();
    }
    let mut found = Workflow::default();
    for folder in FOLDERS {
        let path = format!("{folder}/{}", raw.workflow_id);
        let file = file_at(
            &server.client,
            &server.repo,
            server.sign_in.as_ref(),
            &path,
            &raw.commit_sha,
        );
        match file.await {
            Ok(Some(text)) => {
                found = (file_name(&text), file_jobs(&text));
                break;
            }
            Ok(None) => {}
            // Asked again next time: it may have been the network.
            Err(_) => return found,
        }
    }
    let mut files = FILES.lock().unwrap_or_else(|e| e.into_inner());
    if files.len() > 200 {
        files.clear();
    }
    files.insert(key, found.clone());
    found
}

/// A run Forgejo lists, with its jobs.
async fn listed_run(server: Server, raw: RawRun, checks: JobChecks) -> Run {
    let jobs = jobs_of(&server, &raw, &checks).await;
    let (name, file) = workflow(&server, &raw).await;
    let state = state(&raw.status);
    let finished = state != Some(CheckState::Pending);
    let name = name
        .or_else(|| checks.values().find_map(|check| check.workflow.clone()))
        .unwrap_or_else(|| raw.workflow_id.clone());
    let branch = Some(raw.prettyref.as_str()).filter(|branch| !branch.is_empty());
    Run {
        name,
        trigger: (!raw.trigger_event.is_empty()).then(|| trigger(&raw.trigger_event, branch)),
        url: Some(server.page(raw.index_in_repo)),
        state,
        started_at: raw.started,
        finished_at: raw.stopped.filter(|_| finished),
        groups: jobs.grouped(&file),
    }
}

/// Run `number` on a server that doesn't list its runs: what its jobs' statuses say.
fn run_of_checks(server: &Server, number: u64, checks: &JobChecks) -> Run {
    let states: Vec<Check> = checks.values().cloned().collect();
    let state = summary(&states);
    let finished = state != Some(CheckState::Pending);
    let first = checks.values().next();
    let starts = checks.values().filter_map(|check| check.started_at.clone());
    let ends = checks
        .values()
        .filter_map(|check| check.finished_at.clone());
    Run {
        name: first
            .and_then(|check| check.workflow.clone())
            .unwrap_or_else(|| "Workflow".to_owned()),
        trigger: first.and_then(|check| check.trigger.clone()),
        url: Some(server.page(number)),
        state,
        started_at: starts.min_by_key(|at| seconds(at)),
        finished_at: ends.max_by_key(|at| seconds(at)).filter(|_| finished),
        groups: Jobs::of_checks(checks).grouped(&[]),
    }
}

/// Commit `sha`'s runs with their jobs, and its checks that are other services'.
pub(crate) async fn commit_runs(
    repo: &Repo,
    sign_in: Option<&Credential>,
    sha: &str,
) -> Result<(Vec<Run>, Vec<Check>)> {
    let client = crate::github::client()?;
    let checks = ci::commit_checks(&client, repo, sign_in, sha).await;
    let (mut checks, others) = by_run(repo, checks);
    let server = Server {
        client,
        repo: repo.clone(),
        sign_in: sign_in.cloned(),
        version: servers::forgejo_version(repo, sign_in).await.unwrap_or(0),
    };
    let mut listed = Vec::new();
    if server.version >= LISTS_RUNS {
        listed = server
            .runs(&format!("head_sha={sha}&limit={MOST_RUNS}"))
            .await;
        // Runs of the pull request's base (`pull_request_target`) have its commit, not this one.
        let known: HashSet<u64> = listed.iter().map(|run| run.index_in_repo).collect();
        let missing: Vec<_> = checks
            .keys()
            .filter(|number| !known.contains(number))
            .take(MOST_RUNS)
            .map(|number| {
                let (server, query) = (server.clone(), format!("run_number={number}&limit=1"));
                tauri::async_runtime::spawn(async move { server.runs(&query).await })
            })
            .collect();
        for found in missing {
            listed.extend(found.await.unwrap_or_default());
        }
    }
    let seen: HashSet<u64> = listed.iter().map(|run| run.index_in_repo).collect();
    let asked: Vec<_> = latest_runs(listed)
        .into_iter()
        .take(MOST_RUNS)
        .map(|raw| {
            let jobs = checks.remove(&raw.index_in_repo).unwrap_or_default();
            tauri::async_runtime::spawn(listed_run(server.clone(), raw, jobs))
        })
        .collect();
    let mut runs = Vec::new();
    for run in asked {
        runs.extend(run.await.ok());
    }
    // What's left that isn't listed: every run, on a server that lists none.
    for (number, jobs) in checks.iter().filter(|(number, _)| !seen.contains(number)) {
        runs.push(run_of_checks(&server, *number, jobs));
    }
    sort_runs(&mut runs);
    Ok((runs, others))
}

#[cfg(test)]
mod tests;
