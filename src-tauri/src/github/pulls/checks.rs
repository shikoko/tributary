//! A commit's checks on GitHub: its check runs (named by the workflow runs they're part of)
//! and its commit statuses.

use serde::Deserialize;

use crate::github::{CheckState, api_request};
use crate::requests::{Check, sort_checks};

#[derive(Deserialize)]
struct RawCheckRuns {
    #[serde(default)]
    check_runs: Vec<RawCheckRun>,
}

#[derive(Deserialize)]
struct RawCheckRun {
    name: String,
    status: String,
    conclusion: Option<String>,
    html_url: Option<String>,
    details_url: Option<String>,
    started_at: Option<String>,
    completed_at: Option<String>,
    check_suite: Option<RawSuite>,
    app: Option<RawApp>,
}

#[derive(Deserialize)]
struct RawSuite {
    id: u64,
}

#[derive(Deserialize)]
struct RawApp {
    name: String,
}

#[derive(Deserialize)]
struct RawWorkflowRuns {
    #[serde(default)]
    workflow_runs: Vec<RawWorkflowRun>,
}

#[derive(Deserialize)]
struct RawWorkflowRun {
    name: Option<String>,
    event: String,
    head_branch: Option<String>,
    check_suite_id: u64,
}

#[derive(Deserialize)]
struct RawStatuses {
    #[serde(default)]
    statuses: Vec<RawStatus>,
}

#[derive(Deserialize)]
struct RawStatus {
    context: String,
    state: String,
    target_url: Option<String>,
    description: Option<String>,
    created_at: Option<String>,
    updated_at: Option<String>,
}

/// How a check run or job went, from its status and conclusion (None: skipped, or neither
/// passed nor failed), and whether it's still waiting for a runner.
pub(in crate::github) fn job_state(
    status: &str,
    conclusion: Option<&str>,
) -> (Option<CheckState>, bool) {
    let queued = matches!(status, "queued" | "waiting" | "pending" | "requested");
    let state = if status != "completed" {
        Some(CheckState::Pending)
    } else {
        match conclusion {
            Some("success") => Some(CheckState::Success),
            Some("cancelled") => Some(CheckState::Cancelled),
            Some("failure" | "timed_out" | "action_required" | "startup_failure") => {
                Some(CheckState::Failure)
            }
            _ => None,
        }
    };
    (state, queued)
}

fn run_check(run: RawCheckRun) -> Check {
    // Waiting for a runner: it hasn't started, whatever its started_at says.
    let (state, queued) = job_state(&run.status, run.conclusion.as_deref());
    Check {
        name: run.name,
        state,
        url: run.html_url.or(run.details_url),
        detail: queued.then(|| "Queued".to_string()),
        started_at: run.started_at.filter(|_| !queued),
        finished_at: run.completed_at,
        // The app that ran it, until its workflow run is known (name_workflows).
        workflow: run.app.map(|app| app.name),
        trigger: None,
        suite: run.check_suite.map(|suite| suite.id),
    }
}

/// What started a workflow run, in words: "on push to develop", "on the pull request".
pub(in crate::github) fn trigger(event: &str, branch: Option<&str>) -> String {
    match (event, branch) {
        ("push", Some(branch)) => format!("on push to {branch}"),
        ("push", None) => "on push".into(),
        ("pull_request" | "pull_request_target", _) => "on the pull request".into(),
        ("workflow_dispatch", _) => "run by hand".into(),
        ("schedule", _) => "on a schedule".into(),
        ("merge_group", _) => "in the merge queue".into(),
        ("release", _) => "on a release".into(),
        ("workflow_run", _) => "after another workflow".into(),
        (event, _) => format!("on {}", event.replace('_', " ")),
    }
}

/// Each GitHub Actions check's workflow and what started its run, from the runs for `sha`.
fn name_runs(checks: &mut [Check], runs: Vec<RawWorkflowRun>) {
    for check in checks {
        let Some(run) = runs
            .iter()
            .find(|run| Some(run.check_suite_id) == check.suite)
        else {
            continue;
        };
        if let Some(name) = &run.name {
            check.workflow = Some(name.clone());
        }
        check.trigger = Some(trigger(&run.event, run.head_branch.as_deref()));
    }
}

/// When a workflow ran more than once for the commit for the same reason (a pull request's
/// description edited after it was opened, say), only its latest run's jobs are kept: the
/// earlier runs' are out of date, and GitHub goes by the latest too.
fn keep_latest_runs(checks: &mut Vec<Check>) {
    let same = |a: &Check, b: &Check| {
        a.workflow == b.workflow && a.trigger == b.trigger && a.name == b.name
    };
    let latest: Vec<bool> = checks
        .iter()
        .map(|check| {
            check.trigger.is_none()
                || checks
                    .iter()
                    .filter(|other| other.trigger.is_some() && same(check, other))
                    .all(|other| other.suite <= check.suite)
        })
        .collect();
    let mut keep = latest.into_iter();
    checks.retain(|_| keep.next().unwrap_or(true));
}

/// Names the workflow of each check of `sha` that GitHub Actions ran, and what started it,
/// so the checks can be grouped by run, keeping each workflow's latest run. One request;
/// without it they keep the app's name.
pub(super) async fn name_workflows(
    client: &reqwest::Client,
    full_name: &str,
    token: Option<&str>,
    sha: &str,
    checks: &mut Vec<Check>,
) {
    if checks.iter().all(|check| check.suite.is_none()) {
        return;
    }
    let url = crate::github::url(&format!(
        "/repos/{full_name}/actions/runs?head_sha={sha}&per_page=100"
    ));
    if let Ok(answer) = api_request(client, url, token).send().await
        && answer.status().is_success()
        && let Ok(runs) = answer.json::<RawWorkflowRuns>().await
    {
        name_runs(checks, runs.workflow_runs);
        keep_latest_runs(checks);
    }
}

fn status_check(status: RawStatus) -> Check {
    let state = match status.state.as_str() {
        "success" => Some(CheckState::Success),
        "pending" => Some(CheckState::Pending),
        "failure" | "error" => Some(CheckState::Failure),
        _ => None,
    };
    // A status is set when it starts and changed when it ends.
    let finished = state != Some(CheckState::Pending);
    Check {
        name: status.context,
        state,
        url: status.target_url.filter(|url| !url.is_empty()),
        detail: status.description.filter(|text| !text.is_empty()),
        started_at: status.created_at,
        finished_at: status.updated_at.filter(|_| finished),
        ..Check::default()
    }
}

/// A commit's checks (GitHub Actions and other apps) and commit statuses, failures first.
pub(crate) async fn commit_checks(
    client: &reqwest::Client,
    full_name: &str,
    token: Option<&str>,
    sha: &str,
) -> Vec<Check> {
    let base = crate::github::url(&format!("/repos/{full_name}"));
    let get = |url: String| api_request(client, url, token).send();
    let mut checks: Vec<Check> =
        match get(format!("{base}/commits/{sha}/check-runs?per_page=100")).await {
            Ok(answer) if answer.status().is_success() => answer
                .json::<RawCheckRuns>()
                .await
                .map(|runs| runs.check_runs.into_iter().map(run_check).collect())
                .unwrap_or_default(),
            _ => Vec::new(),
        };
    if let Ok(answer) = get(format!("{base}/commits/{sha}/status")).await
        && answer.status().is_success()
        && let Ok(statuses) = answer.json::<RawStatuses>().await
    {
        checks.extend(statuses.statuses.into_iter().map(status_check));
    }
    sort_checks(&mut checks);
    checks
}

#[cfg(test)]
mod tests;
