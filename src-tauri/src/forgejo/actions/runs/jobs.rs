//! A run's jobs as the graph shows them: how each went and when, from Forgejo's list of them
//! or the commit's statuses, and which waits for which.

use std::collections::{BTreeMap, HashMap, HashSet};

use super::super::{RawJob, state};
use crate::ci::{Job, JobGroup};
use crate::github::CheckState;
use crate::github::runs::{FileJob, groups};
use crate::requests::Check;

/// What a status says of a job that waits for others: Forgejo's, and Gitea's from 28.
const BLOCKED: [&str; 2] = ["Blocked by required conditions", "Waiting for needed jobs"];

/// What Forgejo writes before the id of a job in another workflow file of the same run, when
/// one calls the other: "__namespace..build" is build in the calling one, and
/// "__namespace.3cd81b.lint" is lint in the called one.
const NAMESPACE: &str = "__namespace.";

/// The checks of one run's jobs, by the job's place in the run.
pub(super) type JobChecks = BTreeMap<usize, Check>;

/// A job's steps: how many are finished, how many there are, and the one it's on.
fn steps(raw: &RawJob) -> (u32, u32, Option<String>) {
    let steps = raw.steps.as_deref().unwrap_or_default();
    let count = |steps: usize| u32::try_from(steps).unwrap_or(u32::MAX);
    let going = |status: &str| state(status) == Some(CheckState::Pending);
    let done = steps.iter().filter(|step| !going(&step.status)).count();
    let on = steps.iter().find(|step| step.status == "running");
    (
        count(done),
        count(steps.len()),
        on.map(|step| step.name.clone()),
    )
}

/// The time the first of a job's steps started, and the last one stopped.
fn step_times(raw: &RawJob) -> (Option<String>, Option<String>) {
    let steps = raw.steps.as_deref().unwrap_or_default();
    (
        steps.iter().find_map(|step| step.started.clone()),
        steps.iter().rev().find_map(|step| step.stopped.clone()),
    )
}

/// Whether a job's steps say what `check`, its status, doesn't: how far a running one is, and
/// when one ran that has no status, or whose status is from just before it finished.
pub(super) fn steps_say_more(raw: &RawJob, check: Option<&Check>) -> bool {
    match raw.status.as_str() {
        "running" => true,
        "success" | "failure" | "cancelled" => {
            check.is_none_or(|check| check.state != state(&raw.status))
        }
        _ => false,
    }
}

/// A job Forgejo lists. `check` is its status, which says when it ran; without one (nothing
/// sets them for scheduled runs, say), its steps do.
pub(super) fn job(
    raw: &RawJob,
    check: Option<&Check>,
    url: String,
    run_started: Option<&str>,
) -> Job {
    let state = state(&raw.status);
    let (from, to) = step_times(raw);
    // The status may be from just before the job moved on.
    let check = check.filter(|check| check.state == state);
    let started = check.and_then(|check| check.started_at.clone()).or(from);
    let (started_at, finished_at) = match raw.status.as_str() {
        "waiting" | "blocked" | "skipped" => (None, None),
        "running" => (started.or_else(|| run_started.map(str::to_owned)), None),
        _ => {
            let finished = check.and_then(|check| check.finished_at.clone()).or(to);
            (started, finished)
        }
    };
    let (steps_done, steps, step) = steps(raw);
    Job {
        name: raw.name.clone(),
        state,
        url: Some(url),
        started_at,
        finished_at,
        steps_done,
        steps,
        step,
        why: None,
    }
}

/// A job as its status alone has it.
fn job_of(check: &Check) -> Job {
    Job {
        name: check.name.clone(),
        state: check.state,
        url: check.url.clone(),
        started_at: check.started_at.clone(),
        finished_at: check.finished_at.clone(),
        steps_done: 0,
        steps: 0,
        step: None,
        why: None,
    }
}

/// A run's jobs.
#[derive(Default)]
pub(super) struct Jobs {
    pub(super) jobs: Vec<Job>,
    /// The pages of those that wait for others.
    pub(super) blocked: HashSet<String>,
    /// What each waits for, by its page, as Forgejo lists it.
    pub(super) needs: HashMap<String, Vec<String>>,
}

impl Jobs {
    pub(super) fn of_checks(checks: &JobChecks) -> Self {
        Jobs {
            jobs: checks.values().map(job_of).collect(),
            blocked: checks
                .values()
                .filter(|check| {
                    check
                        .detail
                        .as_deref()
                        .is_some_and(|said| BLOCKED.contains(&said))
                })
                .filter_map(|check| check.url.clone())
                .collect(),
            needs: HashMap::new(),
        }
    }

    /// In groups by the workflow file's jobs. A job that waits for others isn't shown as one
    /// waiting for a machine: its group has no jobs yet.
    pub(super) fn grouped(self, file: &[FileJob]) -> Vec<JobGroup> {
        let mut groups = groups(file, self.jobs);
        let keys: HashSet<String> = groups.iter().map(|group| group.key.clone()).collect();
        for group in &mut groups {
            // The file says what its own jobs wait for. The jobs of a workflow it calls
            // aren't in it, so what they wait for, and what waits for them, is as listed.
            let called = !file.iter().any(|job| job.id == group.key);
            let listed = group
                .jobs
                .iter()
                .filter_map(|job| self.needs.get(job.url.as_ref()?))
                .flatten()
                .filter(|need| called || need.starts_with(NAMESPACE));
            for need in listed {
                let id = need.rsplit('.').next().unwrap_or(need);
                let in_called = format!("job:{id}");
                let key = if keys.contains(&in_called) {
                    in_called
                } else {
                    id.to_owned()
                };
                if keys.contains(&key) && key != group.key && !group.needs.contains(&key) {
                    group.needs.push(key);
                }
            }
            let waits = |job: &Job| {
                job.url
                    .as_ref()
                    .is_some_and(|url| self.blocked.contains(url))
            };
            if !group.needs.is_empty() && group.jobs.iter().all(waits) {
                group.jobs.clear();
            }
        }
        groups
    }
}
