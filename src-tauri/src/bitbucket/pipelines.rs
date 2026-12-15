//! Bitbucket Pipelines: a commit's pipelines as runs, each with its steps in the groups its
//! `bitbucket-pipelines.yml` puts them in (one after another, or side by side in a
//! `parallel` block), the log of a step that failed, and running a failed pipeline again.
//!
//! Bitbucket's API can't run one step again, only a whole pipeline: running it again starts
//! a new pipeline for the same commit, branch and pipeline of the file.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use serde::Deserialize;
use serde_json::{Value, json};
use yaml_rust2::{Yaml, YamlLoader};

use super::{Page, RawName, Repo, all_pages, explain, get, get_file, send};
use crate::ci::{Job, JobGroup, Rerun, Run, failed_and_cancelled};
use crate::ci_log::{CheckLog, bitbucket_log};
use crate::error::Result;
use crate::git::Credential;
use crate::github::CheckState;
use crate::requests::Check;

/// At most this many of a commit's pipelines are read: the newest.
const MOST_PIPELINES: usize = 20;

/// The fields a pipeline is read for.
const PIPELINE_FIELDS: &str = "next,values.uuid,values.build_number,values.state,values.created_on,values.completed_on,values.target,values.trigger.name";

/// The fields a step is read for.
const STEP_FIELDS: &str = "next,values.uuid,values.name,values.state,values.started_on,values.completed_on,values.trigger.type,values.script_commands.name,values.script_commands.command";

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawPipeline {
    uuid: String,
    build_number: u64,
    state: RawState,
    #[serde(default)]
    created_on: Option<String>,
    #[serde(default)]
    completed_on: Option<String>,
    /// What it ran for: a branch (or tag) and which pipeline of the file, or a pull request.
    #[serde(default)]
    target: Value,
    /// "PUSH", "MANUAL", "SCHEDULE", "PULLREQUEST"…
    #[serde(default)]
    trigger: Option<RawName>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawState {
    /// "PENDING", "IN_PROGRESS" or "COMPLETED".
    name: String,
    /// When completed: "SUCCESSFUL", "FAILED", "ERROR", "STOPPED", "EXPIRED" or "NOT_RUN";
    /// none yet for a moment after a pipeline is marked completed.
    #[serde(default)]
    result: Option<RawName>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawStep {
    uuid: String,
    #[serde(default)]
    name: Option<String>,
    state: RawState,
    #[serde(default)]
    started_on: Option<String>,
    #[serde(default)]
    completed_on: Option<String>,
    #[serde(default)]
    trigger: Option<RawType>,
    /// The commands of its `script`, in order.
    #[serde(default)]
    script_commands: Vec<RawCommand>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawType {
    #[serde(rename = "type", default)]
    kind: String,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawCommand {
    #[serde(default)]
    name: String,
    #[serde(default)]
    command: String,
}

impl RawState {
    fn result(&self) -> Option<&str> {
        self.result.as_ref().map(|result| result.name.as_str())
    }

    /// How it went, as a check's state: None when it didn't run. Completed without a result
    /// yet, it's still Pending; with one that isn't known here, Cancelled.
    fn check_state(&self) -> Option<CheckState> {
        match self.name.as_str() {
            "COMPLETED" => match self.result() {
                Some("SUCCESSFUL") => Some(CheckState::Success),
                Some("FAILED" | "ERROR") => Some(CheckState::Failure),
                Some("NOT_RUN") => None,
                Some(_) => Some(CheckState::Cancelled),
                None => Some(CheckState::Pending),
            },
            _ => Some(CheckState::Pending),
        }
    }

    /// Whether it's completed without a result yet.
    fn ending(&self) -> bool {
        self.name == "COMPLETED" && self.result.is_none()
    }

    /// Whether it says how it went: false when it's completed without a result, or with one
    /// that isn't known here.
    fn said(&self) -> bool {
        self.name != "COMPLETED"
            || matches!(
                self.result(),
                Some("SUCCESSFUL" | "FAILED" | "ERROR" | "STOPPED" | "EXPIRED" | "NOT_RUN")
            )
    }
}

/// How `pipeline` went, as a check's state: by its own result, or by its `steps` when that
/// doesn't say. Bitbucket marks a pipeline completed a moment before it gives the result,
/// and a pipeline read then isn't one that was stopped: a step that failed made it fail.
fn pipeline_state(pipeline: &RawPipeline, steps: &[RawStep]) -> Option<CheckState> {
    if pipeline.state.said() {
        return pipeline.state.check_state();
    }
    // As `ci::summary` puts a list of checks: failed if any did, running if any are.
    let states: Vec<Option<CheckState>> =
        steps.iter().map(|step| step.state.check_state()).collect();
    [
        CheckState::Failure,
        CheckState::Pending,
        CheckState::Cancelled,
        CheckState::Success,
    ]
    .into_iter()
    .find(|state| states.contains(&Some(*state)))
    .or(Some(CheckState::Pending))
}

impl RawStep {
    fn manual(&self) -> bool {
        self.trigger
            .as_ref()
            .is_some_and(|trigger| trigger.kind.ends_with("manual"))
    }
}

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

/// A mapping's own keys, with those of what it takes in with `<<: *anchor` (which the YAML
/// reader leaves as a key of its own).
fn merged(item: &Yaml) -> HashMap<String, Yaml> {
    let mut found = HashMap::new();
    let Yaml::Hash(hash) = item else {
        return found;
    };
    for (key, value) in hash {
        let Some(key) = key.as_str() else { continue };
        if key == "<<" {
            let taken: Vec<&Yaml> = match value {
                Yaml::Array(items) => items.iter().collect(),
                other => vec![other],
            };
            for taken in taken {
                for (key, value) in merged(taken) {
                    found.entry(key).or_insert(value);
                }
            }
        } else {
            found.insert(key.to_owned(), value.clone());
        }
    }
    found
}

/// How many steps a `parallel` block runs: `parallel: [- step]` or `parallel: {steps: […]}`.
fn parallel_steps(block: &Yaml) -> usize {
    let steps = match block {
        Yaml::Array(items) => items,
        other => match &merged(other).get("steps") {
            Some(Yaml::Array(items)) => return count_steps(items),
            _ => return 0,
        },
    };
    count_steps(steps)
}

fn count_steps(items: &[Yaml]) -> usize {
    items
        .iter()
        .filter(|item| merged(item).contains_key("step"))
        .count()
}

/// The sizes of the groups a pipeline of `yml` runs its steps in, for the pipeline
/// `selector` names (`("branches", "main")`, `("default", "")`…), or None when the file
/// can't be read for it.
pub(crate) fn file_sizes(yml: &str, selector: &(String, String)) -> Option<Vec<usize>> {
    let documents = YamlLoader::load_from_str(yml).ok()?;
    let pipelines = merged(documents.first()?).get("pipelines")?.clone();
    let pipelines = merged(&pipelines);
    let (kind, pattern) = selector;
    let items = match kind.as_str() {
        "default" => pipelines.get("default")?.clone(),
        "branches" | "tags" | "bookmarks" | "custom" | "pull-requests" => {
            merged(pipelines.get(kind.as_str())?)
                .get(pattern.as_str())?
                .clone()
        }
        _ => return None,
    };
    let Yaml::Array(items) = items else {
        return None;
    };
    let mut sizes = Vec::new();
    for item in &items {
        let item = merged(item);
        if item.contains_key("step") {
            sizes.push(1);
        } else if let Some(block) = item.get("parallel") {
            let count = parallel_steps(block);
            if count > 0 {
                sizes.push(count);
            }
        } else if let Some(stage) = item.get("stage") {
            // A stage's steps run one after another.
            if let Some(Yaml::Array(steps)) = merged(stage).get("steps") {
                sizes.extend(std::iter::repeat_n(1, count_steps(steps)));
            }
        }
        // `variables` for a custom pipeline, and anything else, run nothing.
    }
    Some(sizes)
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

/// Each commit's `bitbucket-pipelines.yml`, as read (None when it has none), by repository
/// and commit: a commit's file doesn't change.
static FILES: LazyLock<Mutex<HashMap<RepoCommit, Option<String>>>> =
    LazyLock::new(Default::default);

/// A repository's full name, in lower case, and a commit in it.
type RepoCommit = (String, String);

/// Commit `id`'s `bitbucket-pipelines.yml`, if it has one.
async fn pipelines_file(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    id: &str,
) -> Option<String> {
    let key = (repo.full_name().to_lowercase(), id.to_owned());
    if let Some(known) = FILES.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
        return known.clone();
    }
    let url = format!("{}/src/{id}/bitbucket-pipelines.yml", repo.api());
    let answer = get(client, &url, sign_in).await.ok()?;
    let text = if answer.status().is_success() {
        Some(answer.text().await.ok()?)
    } else if answer.status() == reqwest::StatusCode::NOT_FOUND {
        None
    } else {
        // Not told (Bitbucket busy, say): asked again next time.
        return None;
    };
    FILES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, text.clone());
    text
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

/// The failed step of the pipeline (or the one) `url` points to: its commands as steps, and
/// the end of its log from the command that failed.
pub(crate) async fn step_log(
    repo: &Repo,
    sign_in: Option<&Credential>,
    url: &str,
) -> Result<CheckLog> {
    let Some((build, wanted)) = pipeline_in(url, repo) else {
        return Ok(CheckLog {
            missing: Some(
                "This build wasn't run by Bitbucket Pipelines, so its log is on its own page."
                    .to_owned(),
            ),
            ..CheckLog::default()
        });
    };
    let client = super::client()?;
    let pipeline = pipeline(&client, repo, sign_in, build).await?;
    let steps = steps(&client, repo, sign_in, &pipeline).await?;
    let step = match &wanted {
        Some(uuid) => steps
            .iter()
            .find(|step| step.uuid.eq_ignore_ascii_case(uuid)),
        None => [CheckState::Failure, CheckState::Cancelled]
            .into_iter()
            .find_map(|state| {
                steps
                    .iter()
                    .find(|step| step.state.check_state() == Some(state))
            }),
    }
    .or_else(|| steps.last())
    .ok_or("That pipeline has no steps.")?;
    let log_url = format!(
        "{}/pipelines/{}/steps/{}/log",
        repo.api(),
        encoded_uuid(&pipeline.uuid),
        encoded_uuid(&step.uuid)
    );
    let response = get_file(&client, &log_url, sign_in).await?;
    let can_rerun = sign_in.is_some();
    if !response.status().is_success() {
        let missing = if sign_in.is_some() {
            "Bitbucket didn't give its log: it may be too old to keep."
        } else {
            "Sign in to Bitbucket to see its log: Settings, Accounts."
        };
        return Ok(CheckLog {
            missing: Some(missing.to_owned()),
            can_rerun,
            ..CheckLog::default()
        });
    }
    let log = response
        .text()
        .await
        .map_err(|e| format!("Couldn't read the log ({e})"))?;
    let commands: Vec<String> = step
        .script_commands
        .iter()
        .map(|command| {
            if command.command.is_empty() {
                command.name.clone()
            } else {
                command.command.clone()
            }
        })
        .collect();
    let (steps, failed_step, lines, cut) = bitbucket_log(&log, &commands, step.state.check_state());
    Ok(CheckLog {
        missing: lines.is_empty().then(|| "Its log is empty.".to_owned()),
        steps,
        step: failed_step,
        lines,
        cut,
        can_rerun,
    })
}

/// A pipeline's target, as Bitbucket takes it to run the pipeline again: as Bitbucket gave
/// it, without its links.
fn target_to_send(target: &Value) -> Value {
    match target {
        Value::Object(fields) => Value::Object(
            fields
                .iter()
                .filter(|(key, _)| *key != "links")
                .map(|(key, value)| (key.clone(), target_to_send(value)))
                .collect(),
        ),
        other => other.clone(),
    }
}

/// Run `pipeline` again: a new pipeline for the same commit, branch and pipeline of the file.
async fn run_again(repo: &Repo, sign_in: &Credential, pipeline: &RawPipeline) -> Result<u64> {
    let sent = send(
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pipelines/", repo.api()),
        json!({ "target": target_to_send(&pipeline.target) }),
        &format!("run pipeline #{} again", pipeline.build_number),
    )
    .await?;
    Ok(sent.body["build_number"].as_u64().unwrap_or_default())
}

/// Run commit `id`'s failed (or stopped) pipelines again, the newest of each pipeline of the
/// file; what that ran.
pub(crate) async fn rerun_failed(repo: &Repo, sign_in: &Credential, id: &str) -> Result<Rerun> {
    let client = super::client()?;
    let pipelines = latest(commit_pipelines(&client, repo, Some(sign_in), id).await?);
    let mut rerun = Rerun::default();
    for pipeline in &pipelines {
        let steps = if pipeline.state.said() {
            Vec::new()
        } else {
            steps(&client, repo, Some(sign_in), pipeline).await?
        };
        let (failed, cancelled) = failed_and_cancelled([pipeline_state(pipeline, &steps)]);
        if failed || cancelled {
            run_again(repo, sign_in, pipeline).await?;
            rerun.add(failed, cancelled);
        }
    }
    Ok(rerun)
}

/// Run the pipeline `url` (a step's page, or a pipeline's) is part of again; its new number.
pub(crate) async fn rerun_pipeline_of(repo: &Repo, sign_in: &Credential, url: &str) -> Result<u64> {
    let (build, _) = pipeline_in(url, repo).ok_or("That isn't a step of a Bitbucket pipeline.")?;
    let client = super::client()?;
    let pipeline = pipeline(&client, repo, Some(sign_in), build).await?;
    run_again(repo, sign_in, &pipeline).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo() -> Repo {
        Repo {
            remote: "origin".into(),
            workspace: "northwind".into(),
            slug: "atlas-deploy".into(),
        }
    }

    fn recorded<T: serde::de::DeserializeOwned>(text: &str) -> Vec<T> {
        serde_json::from_str::<Page<T>>(text)
            .unwrap_or_else(|e| panic!("{e}"))
            .values
    }

    const FILE: &str = include_str!("../../tests/bitbucket/bitbucket-pipelines.yml");

    #[test]
    fn reads_which_steps_run_side_by_side_from_the_file() {
        // Recorded from Bitbucket: its steps go by anchors, taken in with `<<:`.
        let main = ("branches".to_owned(), "master".to_owned());
        assert_eq!(file_sizes(FILE, &main), Some(vec![1, 3, 1]));
        let default = ("default".to_owned(), String::new());
        assert_eq!(file_sizes(FILE, &default), Some(vec![1, 3, 1]));
        assert_eq!(file_sizes(FILE, &("custom".into(), "deploy".into())), None);
        let other = "pipelines:\n  custom:\n    deploy:\n      - variables:\n          - name: TARGET\n      - step:\n          script: [make]\n      - parallel:\n          fail-fast: true\n          steps:\n            - step:\n                script: [a]\n            - step:\n                script: [b]\n      - stage:\n          name: Ship\n          steps:\n            - step:\n                script: [c]\n            - step:\n                script: [d]\n";
        assert_eq!(
            file_sizes(other, &("custom".into(), "deploy".into())),
            Some(vec![1, 2, 1, 1])
        );
        assert_eq!(file_sizes("pipelines: [", &main), None);
    }

    #[test]
    fn draws_a_pipeline_with_its_parallel_steps_in_a_box() {
        let pipelines: Vec<RawPipeline> =
            recorded(include_str!("../../tests/bitbucket/pipelines.json"));
        let steps: Vec<RawStep> =
            recorded(include_str!("../../tests/bitbucket/pipeline-steps.json"));
        let newest = &pipelines[0];
        assert_eq!(newest.build_number, 189);
        let sizes = file_sizes(FILE, &selector(&newest.target));
        let groups = groups(&repo(), 189, &steps, sizes);
        let shape: Vec<(String, usize, bool)> = groups
            .iter()
            .map(|group| (group.name.clone(), group.jobs.len(), group.matrix))
            .collect();
        assert_eq!(
            shape,
            [
                ("Setup testing resources".to_owned(), 1, false),
                ("In parallel".to_owned(), 3, true),
                ("Push and Tag".to_owned(), 1, false),
            ]
        );
        assert_eq!(groups[1].needs, ["1"]);
        assert_eq!(groups[2].needs, ["2"]);
        let test = &groups[1].jobs[0];
        assert_eq!(test.name, "Test");
        assert_eq!(test.state, Some(CheckState::Success));
        assert_eq!(
            test.url.as_deref(),
            Some(
                "https://bitbucket.org/northwind/atlas-deploy/pipelines/results/189/steps/%7Bbb6259c4-655f-48a7-8147-f91b2bf159c8%7D"
            )
        );
        assert_eq!((test.steps_done, test.steps), (3, 3));
        let run = run(&repo(), newest, &steps, groups);
        assert_eq!(run.name, "Pipeline #189");
        assert_eq!(run.trigger.as_deref(), Some("on push to master"));
        assert_eq!(run.state, Some(CheckState::Success));
        assert_eq!(
            run.url.as_deref(),
            Some("https://bitbucket.org/northwind/atlas-deploy/pipelines/results/189")
        );
        assert!(run.finished_at.is_some());
    }

    #[test]
    fn tells_steps_side_by_side_by_when_they_started_without_the_file() {
        let steps: Vec<RawStep> =
            recorded(include_str!("../../tests/bitbucket/pipeline-steps.json"));
        let groups = groups(&repo(), 189, &steps, None);
        let sizes: Vec<usize> = groups.iter().map(|group| group.jobs.len()).collect();
        assert_eq!(sizes, [1, 3, 1]);
        // A file that doesn't fit the steps is no help.
        let groups = super::groups(&repo(), 189, &steps, Some(vec![2, 2]));
        assert_eq!(groups.len(), 3);
    }

    #[test]
    fn shows_a_step_waiting_for_someone_to_run_it() {
        let pipelines: Vec<RawPipeline> =
            recorded(include_str!("../../tests/bitbucket/pipelines.json"));
        // Waiting for someone to start its last step.
        let paused = &pipelines[1];
        assert_eq!(paused.state.check_state(), Some(CheckState::Pending));
        assert_eq!(
            trigger(paused).as_deref(),
            Some("on push to feature/BCAT-5931")
        );
        let steps: Vec<RawStep> = recorded(include_str!(
            "../../tests/bitbucket/pipeline-steps-paused.json"
        ));
        let groups = groups(
            &repo(),
            paused.build_number,
            &steps,
            file_sizes(FILE, &("default".into(), String::new())),
        );
        let last = &groups.last().unwrap_or_else(|| panic!("no groups")).jobs[0];
        assert_eq!(last.name, "Release development version");
        assert_eq!(last.state, Some(CheckState::Pending));
        assert_eq!(last.started_at, None);
        assert_eq!(
            last.why.as_deref(),
            Some("Runs when someone starts it on Bitbucket")
        );
        let run = run(&repo(), paused, &steps, groups);
        assert_eq!(run.finished_at, None);
    }

    #[test]
    fn keeps_the_newest_run_of_each_pipeline() {
        let pipeline = |build: u64, kind: &str, pattern: &str, result: &str| -> RawPipeline {
            serde_json::from_value(json!({
                "uuid": format!("{{{build}}}"), "build_number": build,
                "state": {"name": "COMPLETED", "result": {"name": result}},
                "target": {"type": "pipeline_ref_target", "ref_type": "branch", "ref_name": "main",
                           "selector": {"type": kind, "pattern": pattern}},
                "trigger": {"name": "PUSH"}
            }))
            .unwrap_or_else(|e| panic!("{e}"))
        };
        let kept = latest(vec![
            pipeline(12, "branches", "main", "SUCCESSFUL"),
            pipeline(11, "custom", "deploy", "FAILED"),
            pipeline(10, "branches", "main", "FAILED"),
        ]);
        let builds: Vec<u64> = kept.iter().map(|pipeline| pipeline.build_number).collect();
        assert_eq!(builds, [12, 11]);
        assert_eq!(run_name(&kept[1]), "Pipeline #11: deploy");
        assert_eq!(kept[1].state.check_state(), Some(CheckState::Failure));
        let stopped = pipeline(9, "default", "", "STOPPED");
        assert_eq!(stopped.state.check_state(), Some(CheckState::Cancelled));
        let skipped = pipeline(8, "default", "", "NOT_RUN");
        assert_eq!(skipped.state.check_state(), None);
    }

    fn ended(result: Option<&str>) -> RawState {
        let state = match result {
            Some(result) => json!({"name": "COMPLETED", "result": {"name": result}}),
            None => json!({"name": "COMPLETED", "type": "pipeline_state_completed"}),
        };
        serde_json::from_value(state).unwrap_or_else(|e| panic!("{e}"))
    }

    /// Pipeline #22 of the live test's: one step, that fails on purpose.
    fn pipeline_22(state: RawState) -> RawPipeline {
        let mut pipeline: RawPipeline = serde_json::from_value(json!({
            "uuid": "{0d6d2f7c-5a54-4b8e-9d8e-3f1c2b7a9e10}", "build_number": 22,
            "state": {"name": "PENDING"},
            "created_on": "2026-12-15T12:15:37.259153981Z",
            "completed_on": "2026-12-15T12:16:01.740648345Z",
            "target": {"type": "pipeline_ref_target", "ref_type": "branch",
                       "ref_name": "tributary-test/1797336931",
                       "selector": {"type": "branches", "pattern": "tributary-test/**"}},
            "trigger": {"name": "PUSH"}
        }))
        .unwrap_or_else(|e| panic!("{e}"));
        pipeline.state = state;
        pipeline
    }

    fn step(name: &str, state: RawState) -> RawStep {
        let mut step: RawStep = serde_json::from_value(json!({
            "uuid": format!("{{{name}}}"), "name": name, "state": {"name": "PENDING"},
            "started_on": "2026-12-15T12:15:52.582325631Z",
            "completed_on": "2026-12-15T12:16:01.662567429Z",
            "script_commands": [{"name": "echo \"Tributary's test\""}, {"name": "test -f no-such-file"}]
        }))
        .unwrap_or_else(|e| panic!("{e}"));
        step.state = state;
        step
    }

    #[test]
    fn goes_by_its_steps_until_a_pipeline_says_how_it_went() {
        // Read a moment after it ended: completed, but with no result yet, and its step
        // failed. It failed; it wasn't stopped.
        let failed = step("Fails on purpose", ended(Some("FAILED")));
        let without_result = pipeline_22(ended(None));
        assert!(!without_result.state.said());
        let steps = [failed.clone()];
        let drawn = run(
            &repo(),
            &without_result,
            &steps,
            groups(&repo(), 22, &steps, None),
        );
        assert_eq!(drawn.state, Some(CheckState::Failure));
        assert_eq!(drawn.groups[0].jobs[0].state, Some(CheckState::Failure));
        assert_eq!(
            drawn.finished_at.as_deref(),
            Some("2026-12-15T12:16:01.740648345Z")
        );
        // So with a result that isn't known here.
        let new_result = pipeline_22(ended(Some("SOMETHING_NEW")));
        assert_eq!(
            pipeline_state(&new_result, &steps),
            Some(CheckState::Failure)
        );

        // By the steps: any that failed, else any still going, else any stopped, else passed.
        let passed = step("Build", ended(Some("SUCCESSFUL")));
        let stopped = step("Deploy", ended(Some("STOPPED")));
        assert_eq!(
            pipeline_state(&without_result, &[passed.clone(), stopped.clone()]),
            Some(CheckState::Cancelled)
        );
        assert_eq!(
            pipeline_state(&without_result, &[passed.clone(), stopped, failed.clone()]),
            Some(CheckState::Failure)
        );
        assert_eq!(
            pipeline_state(&without_result, std::slice::from_ref(&passed)),
            Some(CheckState::Success)
        );
        // A step can be read without its result too: it isn't done as far as anyone can tell,
        // and nor is the pipeline.
        let finishing = step("Fails on purpose", ended(None));
        assert_eq!(finishing.state.check_state(), Some(CheckState::Pending));
        let stopped = step("Deploy", ended(Some("STOPPED")));
        assert_eq!(
            pipeline_state(&without_result, &[stopped, finishing.clone()]),
            Some(CheckState::Pending)
        );
        let steps = [passed, finishing];
        let drawn = run(
            &repo(),
            &without_result,
            &steps,
            groups(&repo(), 22, &steps, None),
        );
        assert_eq!(drawn.state, Some(CheckState::Pending));
        assert_eq!(drawn.finished_at, None);
        let job = drawn.groups.iter().flat_map(|group| &group.jobs).last();
        assert_eq!(
            job.map(|job| (job.state, job.steps_done)),
            Some((Some(CheckState::Pending), 0))
        );
        assert_eq!(
            pipeline_state(&without_result, &[]),
            Some(CheckState::Pending)
        );

        // Once it says, that's how it went: stopped after a step failed is stopped.
        for (result, state) in [
            ("SUCCESSFUL", Some(CheckState::Success)),
            ("FAILED", Some(CheckState::Failure)),
            ("ERROR", Some(CheckState::Failure)),
            ("STOPPED", Some(CheckState::Cancelled)),
            ("EXPIRED", Some(CheckState::Cancelled)),
            ("NOT_RUN", None),
        ] {
            let pipeline = pipeline_22(ended(Some(result)));
            assert!(pipeline.state.said(), "{result}");
            assert_eq!(
                pipeline_state(&pipeline, std::slice::from_ref(&failed)),
                state,
                "{result}"
            );
        }
        let running: RawState = serde_json::from_value(json!({
            "name": "IN_PROGRESS", "stage": {"name": "RUNNING"}
        }))
        .unwrap_or_else(|e| panic!("{e}"));
        assert!(running.said());
        assert_eq!(
            pipeline_state(&pipeline_22(running), &[failed]),
            Some(CheckState::Pending)
        );
    }

    #[test]
    fn runs_again_a_pipeline_read_before_it_says_how_it_went() {
        // What Run again offers, and runs, for a pipeline read before its result: as for the
        // result it then gets.
        let without_result = pipeline_22(ended(None));
        let failed = [step("Fails on purpose", ended(Some("FAILED")))];
        assert_eq!(
            failed_and_cancelled([pipeline_state(&without_result, &failed)]),
            (true, false)
        );
        let stopped = [step("Fails on purpose", ended(Some("STOPPED")))];
        assert_eq!(
            failed_and_cancelled([pipeline_state(&without_result, &stopped)]),
            (false, true)
        );
        // A stopped pipeline is still run again as a cancelled one.
        let was_stopped = pipeline_22(ended(Some("STOPPED")));
        assert_eq!(
            failed_and_cancelled([pipeline_state(&was_stopped, &[])]),
            (false, true)
        );
        // One still finishing isn't run again yet.
        let finishing = [step("Fails on purpose", ended(None))];
        assert_eq!(
            failed_and_cancelled([pipeline_state(&without_result, &finishing)]),
            (false, false)
        );
    }

    #[test]
    fn words_what_started_a_pipeline() {
        let with = |target: Value, trigger: &str| -> Option<String> {
            let pipeline: RawPipeline = serde_json::from_value(json!({
                "uuid": "{1}", "build_number": 1, "state": {"name": "PENDING"},
                "target": target, "trigger": {"name": trigger}
            }))
            .unwrap_or_else(|e| panic!("{e}"));
            super::trigger(&pipeline)
        };
        let branch =
            json!({"type": "pipeline_ref_target", "ref_type": "branch", "ref_name": "main"});
        assert_eq!(
            with(branch.clone(), "PUSH").as_deref(),
            Some("on push to main")
        );
        assert_eq!(
            with(branch.clone(), "MANUAL").as_deref(),
            Some("run by hand")
        );
        assert_eq!(with(branch, "SCHEDULE").as_deref(), Some("on a schedule"));
        let tag = json!({"type": "pipeline_ref_target", "ref_type": "tag", "ref_name": "v2.1"});
        assert_eq!(with(tag, "PUSH").as_deref(), Some("on tag v2.1"));
        let pull = json!({"type": "pipeline_pullrequest_target", "source": "feature", "destination": "main"});
        assert_eq!(with(pull, "PUSH").as_deref(), Some("on the pull request"));
    }

    #[test]
    fn finds_the_pipeline_and_step_in_an_address() {
        let repo = repo();
        assert_eq!(
            pipeline_in(
                "https://bitbucket.org/northwind/atlas-deploy/addon/pipelines/home#!/results/189",
                &repo
            ),
            Some((189, None))
        );
        assert_eq!(
            pipeline_in(
                "https://bitbucket.org/Northwind/Atlas-Deploy/pipelines/results/189/steps/%7Bbb6259c4-655f%7D",
                &repo
            ),
            Some((189, Some("{bb6259c4-655f}".to_owned())))
        );
        assert_eq!(
            pipeline_in(
                "https://bitbucket.org/northwind/atlas-deploy/pipelines/results/189",
                &repo
            ),
            Some((189, None))
        );
        assert_eq!(
            pipeline_in(
                "https://bitbucket.org/northwind/other/pipelines/results/189",
                &repo
            ),
            None
        );
        assert_eq!(
            pipeline_in("https://ci.example.com/browse/ATLAS-212", &repo),
            None
        );
    }

    #[test]
    fn sends_a_pipelines_target_back_without_its_links() {
        let pipelines: Vec<RawPipeline> =
            recorded(include_str!("../../tests/bitbucket/pipelines.json"));
        let sent = target_to_send(&pipelines[0].target);
        assert_eq!(sent["type"], "pipeline_ref_target");
        assert_eq!(sent["ref_name"], "master");
        assert_eq!(sent["selector"]["type"], "branches");
        assert_eq!(
            sent["commit"]["hash"],
            "fdd0efb820730333c541a6828dcf06a944d9ae6f"
        );
        assert!(sent["commit"].get("links").is_none(), "{sent}");
    }
}
