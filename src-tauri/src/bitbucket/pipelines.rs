//! Bitbucket Pipelines: a commit's pipelines as runs, each with its steps in the groups its
//! `bitbucket-pipelines.yml` puts them in (one after another, or side by side in a
//! `parallel` block), the log of a step that failed, and running a failed pipeline again.
//!
//! Bitbucket's API can't run one step again, only a whole pipeline: running it again starts
//! a new pipeline for the same commit, branch and pipeline of the file.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use serde_json::Value;

use super::{Page, Repo, all_pages, explain, get};
use crate::ci::{Job, JobGroup, Run};
use crate::error::Result;
use crate::git::Credential;
use crate::github::CheckState;
use crate::requests::Check;

mod file;
mod logs;
mod raw;
mod rerun;

use file::{file_sizes, pipelines_file};
pub(crate) use logs::step_log;
use raw::{RawPipeline, RawStep, pipeline_state};
pub(crate) use rerun::{rerun_failed, rerun_pipeline_of};

/// At most this many of a commit's pipelines are read: the newest.
const MOST_PIPELINES: usize = 20;

/// The fields a pipeline is read for.
const PIPELINE_FIELDS: &str = "next,values.uuid,values.build_number,values.state,values.created_on,values.completed_on,values.target,values.trigger.name";

/// The fields a step is read for.
const STEP_FIELDS: &str = "next,values.uuid,values.name,values.state,values.started_on,values.completed_on,values.trigger.type,values.script_commands.name,values.script_commands.command";

/// Which pipeline of the file a run was: its `selector` (`{"type": "branches", "pattern":
/// "main"}`, `{"type": "default"}`, a custom pipeline's name…).
fn selector(target: &Value) -> (String, String) {
    let selector = &target["selector"];
    (
        selector["type"].as_str().unwrap_or_default().to_owned(),
        selector["pattern"].as_str().unwrap_or_default().to_owned(),
    )
}

/// What started a pipeline, in words: "on push to main", "on the pull request".
fn trigger(pipeline: &RawPipeline) -> Option<String> {
    let target = &pipeline.target;
    if target["type"] == "pipeline_pullrequest_target" {
        return Some("on the pull request".into());
    }
    let reference = target["ref_name"].as_str().filter(|name| !name.is_empty());
    let tag = target["ref_type"] == "tag";
    let said = match pipeline
        .trigger
        .as_ref()
        .map(|trigger| trigger.name.as_str())
    {
        Some("PUSH") => match (reference, tag) {
            (Some(name), true) => format!("on tag {name}"),
            (Some(name), false) => format!("on push to {name}"),
            (None, _) => "on push".into(),
        },
        Some("MANUAL") => "run by hand".into(),
        Some("SCHEDULE") => "on a schedule".into(),
        Some("PULLREQUEST") => "on the pull request".into(),
        Some("PARENT_STEP") => "from another pipeline".into(),
        Some(other) if !other.is_empty() => {
            format!("on {}", other.to_lowercase().replace('_', " "))
        }
        _ => return reference.map(|name| format!("on {name}")),
    };
    Some(said)
}

/// A run's name: "Pipeline #189", with a custom pipeline's own name after it.
fn run_name(pipeline: &RawPipeline) -> String {
    let (kind, pattern) = selector(&pipeline.target);
    if kind == "custom" && !pattern.is_empty() {
        format!("Pipeline #{}: {pattern}", pipeline.build_number)
    } else {
        format!("Pipeline #{}", pipeline.build_number)
    }
}

/// The newest of `pipelines` (newest first) for each pipeline of the file: one run again
/// leaves the one before behind, which is no longer how the commit stands.
pub(crate) fn latest(pipelines: Vec<RawPipeline>) -> Vec<RawPipeline> {
    let mut seen = Vec::new();
    let mut kept = Vec::new();
    for pipeline in pipelines {
        let key = (
            pipeline.target["type"]
                .as_str()
                .unwrap_or_default()
                .to_owned(),
            selector(&pipeline.target),
        );
        if !seen.contains(&key) {
            seen.push(key);
            kept.push(pipeline);
        }
    }
    kept
}

/// A step's page on Bitbucket.
fn step_url(repo: &Repo, build: u64, step: &str) -> String {
    format!(
        "{}/pipelines/results/{build}/steps/{}",
        repo.page(),
        encoded_uuid(step)
    )
}

/// A pipeline's page on Bitbucket.
fn pipeline_url(repo: &Repo, build: u64) -> String {
    format!("{}/pipelines/results/{build}", repo.page())
}

/// A uuid as an address takes it: `{…}` → `%7B…%7D`.
fn encoded_uuid(uuid: &str) -> String {
    let bare = uuid.trim_start_matches('{').trim_end_matches('}');
    format!("%7B{bare}%7D")
}

/// A step as a job of the graph.
fn job(repo: &Repo, build: u64, step: &RawStep, index: usize) -> Job {
    let state = step.state.check_state();
    let done = state != Some(CheckState::Pending);
    let commands = step.script_commands.len() as u32;
    Job {
        name: step
            .name
            .clone()
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| format!("Step {}", index + 1)),
        state,
        url: Some(step_url(repo, build, &step.uuid)),
        started_at: step.started_on.clone(),
        finished_at: if done {
            step.completed_on.clone()
        } else {
            None
        },
        steps_done: if done { commands } else { 0 },
        steps: commands,
        step: None,
        why: (state == Some(CheckState::Pending) && step.manual() && step.started_on.is_none())
            .then(|| "Runs when someone starts it on Bitbucket".to_owned()),
    }
}

/// The groups the steps of a pipeline ran in, from `sizes` (how many steps each group has,
/// in order: 1 for a step on its own, more for a `parallel` block), or by when they started
/// when the file doesn't say: steps started together ran side by side.
fn groups(repo: &Repo, build: u64, steps: &[RawStep], sizes: Option<Vec<usize>>) -> Vec<JobGroup> {
    let sizes = sizes
        .filter(|sizes| sizes.iter().sum::<usize>() == steps.len())
        .unwrap_or_else(|| sizes_by_start(steps));
    let mut groups: Vec<JobGroup> = Vec::new();
    let mut next = 0;
    for size in sizes {
        let jobs: Vec<Job> = (next..next + size)
            .map(|index| job(repo, build, &steps[index], index))
            .collect();
        next += size;
        let key = (groups.len() + 1).to_string();
        let needs = groups
            .last()
            .map(|group| vec![group.key.clone()])
            .unwrap_or_default();
        let parallel = jobs.len() > 1;
        groups.push(JobGroup {
            key,
            name: if parallel {
                "In parallel".to_owned()
            } else {
                jobs[0].name.clone()
            },
            needs,
            matrix: parallel,
            jobs,
        });
    }
    groups
}

/// Steps that started within a few seconds of each other ran side by side.
fn sizes_by_start(steps: &[RawStep]) -> Vec<usize> {
    let started = |step: &RawStep| step.started_on.as_deref().and_then(crate::ci_log::seconds);
    let mut sizes: Vec<usize> = Vec::new();
    let mut first_start: Option<i64> = None;
    for step in steps {
        let start = started(step);
        match (start, first_start) {
            (Some(start), Some(first)) if (start - first).abs() <= 5 => {
                if let Some(last) = sizes.last_mut() {
                    *last += 1;
                }
            }
            _ => {
                sizes.push(1);
                first_start = start;
            }
        }
    }
    sizes
}

/// A pipeline as a run of the graph, with its `steps` in `groups`.
fn run(repo: &Repo, pipeline: &RawPipeline, steps: &[RawStep], groups: Vec<JobGroup>) -> Run {
    let state = pipeline_state(pipeline, steps);
    Run {
        name: run_name(pipeline),
        trigger: trigger(pipeline),
        url: Some(pipeline_url(repo, pipeline.build_number)),
        state,
        started_at: pipeline.created_on.clone(),
        finished_at: if state == Some(CheckState::Pending) {
            None
        } else {
            pipeline.completed_on.clone()
        },
        groups,
    }
}

/// The steps of each finished pipeline, by its uuid: they don't change any more, once the
/// pipeline and each of them has said how it went.
static FINISHED_STEPS: LazyLock<Mutex<HashMap<String, Vec<RawStep>>>> =
    LazyLock::new(Default::default);

/// A pipeline's steps, in the file's order.
async fn steps(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    pipeline: &RawPipeline,
) -> Result<Vec<RawStep>> {
    if let Some(steps) = FINISHED_STEPS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&pipeline.uuid)
    {
        return Ok(steps.clone());
    }
    let url = format!(
        "{}/pipelines/{}/steps/?pagelen=100&fields={STEP_FIELDS}",
        repo.api(),
        encoded_uuid(&pipeline.uuid)
    );
    let steps: Vec<RawStep> =
        all_pages(client, &url, sign_in, 2, "list the pipeline's steps").await?;
    let finished = pipeline.state.name == "COMPLETED"
        && pipeline.state.said()
        && steps.iter().all(|step| !step.state.ending());
    if finished {
        FINISHED_STEPS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(pipeline.uuid.clone(), steps.clone());
    }
    Ok(steps)
}

/// Commit `id`'s pipelines, newest first.
async fn commit_pipelines(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    id: &str,
) -> Result<Vec<RawPipeline>> {
    let url = format!(
        "{}/pipelines/?target.commit.hash={id}&sort=-created_on&pagelen={MOST_PIPELINES}&fields={PIPELINE_FIELDS}",
        repo.api()
    );
    let response = get(client, &url, sign_in).await?;
    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        // Pipelines isn't turned on for the repository.
        return Ok(Vec::new());
    }
    if !status.is_success() {
        let body: Value = response.json().await.unwrap_or_default();
        return Err(explain(
            status,
            &body,
            "list the commit's pipelines",
            sign_in.is_some(),
        ));
    }
    let page: Page<RawPipeline> = response
        .json()
        .await
        .map_err(|e| format!("Couldn't read Bitbucket's answer ({e})"))?;
    Ok(page.values)
}

/// Commit `id`'s pipelines as runs (the newest of each pipeline of the file), with their
/// steps in groups. Empty when Pipelines isn't used, or Bitbucket can't be asked.
pub(crate) async fn commit_runs(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    id: &str,
) -> Vec<Run> {
    let Ok(pipelines) = commit_pipelines(client, repo, sign_in, id).await else {
        return Vec::new();
    };
    let pipelines = latest(pipelines);
    if pipelines.is_empty() {
        return Vec::new();
    }
    let file = pipelines_file(client, repo, sign_in, id).await;
    let mut runs = Vec::new();
    for pipeline in &pipelines {
        let Ok(steps) = steps(client, repo, sign_in, pipeline).await else {
            continue;
        };
        let sizes = file
            .as_deref()
            .and_then(|file| file_sizes(file, &selector(&pipeline.target)));
        let groups = groups(repo, pipeline.build_number, &steps, sizes);
        runs.push(run(repo, pipeline, &steps, groups));
    }
    runs
}

/// Whether a build status is a Pipelines pipeline's, which the runs show in full.
pub(crate) fn from_pipelines(check: &Check) -> bool {
    check.workflow.as_deref() == Some("Pipelines")
}

/// A pipeline's number and, when it names one, its step's uuid, from the address of its page
/// (`…/pipelines/results/189/steps/%7B…%7D`) or of its build status
/// (`…/addon/pipelines/home#!/results/189`), if it's one of `repo`'s.
pub(crate) fn pipeline_in(url: &str, repo: &Repo) -> Option<(u64, Option<String>)> {
    let page = repo.page();
    let rest = url
        .get(..page.len())
        .filter(|start| start.eq_ignore_ascii_case(&page))
        .map(|_| &url[page.len()..])?;
    let rest = rest
        .strip_prefix("/pipelines/results/")
        .or_else(|| rest.strip_prefix("/addon/pipelines/home#!/results/"))?;
    let (number, step) = match rest.split_once("/steps/") {
        Some((number, step)) => (number, Some(step)),
        None => (rest.split(['/', '?', '#']).next().unwrap_or_default(), None),
    };
    let number: u64 = number.parse().ok()?;
    let step = step
        .map(|step| {
            step.split(['/', '?', '#'])
                .next()
                .unwrap_or_default()
                .replace("%7B", "{")
                .replace("%7b", "{")
                .replace("%7D", "}")
                .replace("%7d", "}")
        })
        .filter(|step| !step.is_empty())
        .map(|step| {
            if step.starts_with('{') {
                step
            } else {
                format!("{{{step}}}")
            }
        });
    Some((number, step))
}

/// Pipeline number `build` of `repo`.
async fn pipeline(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    build: u64,
) -> Result<RawPipeline> {
    let url = format!(
        "{}/pipelines/{build}?fields=uuid,build_number,state,created_on,completed_on,target,trigger.name",
        repo.api()
    );
    let response = get(client, &url, sign_in).await?;
    let status = response.status();
    let body: Value = response.json().await.unwrap_or_default();
    if !status.is_success() {
        return Err(explain(
            status,
            &body,
            &format!("find pipeline #{build}"),
            sign_in.is_some(),
        ));
    }
    serde_json::from_value(body)
        .map_err(|e| format!("Couldn't read Bitbucket's answer ({e})").into())
}

#[cfg(test)]
mod tests;
