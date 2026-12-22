//! A commit's CI run by run, with its jobs in groups (see `ci`).

use std::collections::HashMap;
use std::path::Path;
use std::time::Instant;

use crate::error::Result;
use crate::github::CheckState;
use crate::requests::Check;
use crate::site::{CheckSite, RepoSite, on_site, site_of};

use super::{CommitRuns, Job, JobGroup, KNOWN, Run, ended_badly, summary};

/// Commit `id`'s CI run by run (its GitHub Actions workflow runs, or its latest GitLab
/// pipeline), with its jobs in groups and which group waits for which.
pub async fn commit_runs(path: &Path, id: String) -> Result<CommitRuns> {
    let site = site_of(path).await?;
    let (runs, others, url) = on_site!(&site, site => site.commit_runs(&id).await)?;
    let (signed_in, name, forge) =
        on_site!(&site, site => (site.signed_in(), site.name(), site.forge()));
    let jobs = job_checks(&runs);
    let failed_job = jobs.iter().any(|job| ended_badly(job.state));
    let states: Vec<Check> = jobs
        .into_iter()
        .chain(others.iter().cloned())
        .chain(going(&runs))
        .collect();
    // What's seen here is the latest: the dot follows it.
    if let Some(state) = summary(&states) {
        let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
        known.get_or_insert_with(HashMap::new).insert(
            (path.to_string_lossy().into_owned(), id.clone()),
            (Instant::now(), Some(state)),
        );
    }
    let to_rerun = failed_job
        || on_site!(&site, site => others.iter().any(|check| {
            ended_badly(check.state) && site.runs_again_check(check)
        }));
    let can_rerun = to_rerun && on_site!(&site, site => site.runs_again().await);
    Ok(CommitRuns {
        runs,
        others,
        can_rerun,
        signed_in,
        site: name,
        forge,
        url,
    })
}

/// The runs' jobs as checks: their names and states.
fn job_checks(runs: &[Run]) -> Vec<Check> {
    runs.iter()
        .flat_map(|run| run.groups.iter().flat_map(|group| &group.jobs))
        .map(|job| Check {
            name: job.name.clone(),
            state: job.state,
            ..Check::default()
        })
        .collect()
}

/// The runs that are still going, as checks: between two jobs, none may be running while more
/// are to come.
pub(super) fn going(runs: &[Run]) -> impl Iterator<Item = Check> {
    runs.iter()
        .filter(|run| run.state == Some(CheckState::Pending))
        .map(|run| Check {
            name: run.name.clone(),
            state: run.state,
            ..Check::default()
        })
}

/// Put a commit's runs in order: the ones still going first, then the failed ones, then the
/// rest, each by name.
pub(crate) fn sort_runs(runs: &mut [Run]) {
    let order = |run: &Run| match run.state {
        Some(CheckState::Pending) => 0,
        Some(CheckState::Failure) => 1,
        _ => 2,
    };
    runs.sort_by(|a, b| order(a).cmp(&order(b)).then_with(|| a.name.cmp(&b.name)));
}

/// A GitLab pipeline as a run: a group for each stage, in order, each waiting for the one
/// before (as stages do).
pub(crate) fn pipeline(url: Option<String>, jobs: Vec<Check>) -> Run {
    let mut groups: Vec<JobGroup> = Vec::new();
    for check in jobs {
        let stage = check.workflow.clone().unwrap_or_else(|| "jobs".into());
        if groups.last().is_none_or(|group| group.key != stage) {
            let needs = groups
                .last()
                .map(|group| vec![group.key.clone()])
                .unwrap_or_default();
            groups.push(JobGroup {
                key: stage.clone(),
                name: stage,
                needs,
                matrix: true,
                jobs: Vec::new(),
            });
        }
        if let Some(group) = groups.last_mut() {
            group.jobs.push(Job {
                name: check.name,
                state: check.state,
                url: check.url,
                started_at: check.started_at,
                finished_at: check.finished_at,
                steps_done: 0,
                steps: 0,
                step: None,
                why: None,
            });
        }
    }
    let states: Vec<Check> = groups
        .iter()
        .flat_map(|group| &group.jobs)
        .map(|job| Check {
            state: job.state,
            ..Check::default()
        })
        .collect();
    let starts = groups
        .iter()
        .flat_map(|group| &group.jobs)
        .filter_map(|job| job.started_at.clone());
    let state = summary(&states);
    let finished = state != Some(CheckState::Pending);
    Run {
        name: "Pipeline".into(),
        trigger: None,
        url,
        state,
        started_at: starts.clone().min(),
        finished_at: groups
            .iter()
            .flat_map(|group| &group.jobs)
            .filter_map(|job| job.finished_at.clone())
            .max()
            .filter(|_| finished),
        groups,
    }
}
