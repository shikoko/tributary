use serde_json::json;

use super::file::file_sizes;
use super::raw::{RawPipeline, RawState, RawStep, pipeline_state};
use super::rerun::target_to_send;
use super::*;
use crate::ci::failed_and_cancelled;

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

const FILE: &str = include_str!("../../../tests/bitbucket/bitbucket-pipelines.yml");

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
        recorded(include_str!("../../../tests/bitbucket/pipelines.json"));
    let steps: Vec<RawStep> =
        recorded(include_str!("../../../tests/bitbucket/pipeline-steps.json"));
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
        recorded(include_str!("../../../tests/bitbucket/pipeline-steps.json"));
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
        recorded(include_str!("../../../tests/bitbucket/pipelines.json"));
    // Waiting for someone to start its last step.
    let paused = &pipelines[1];
    assert_eq!(paused.state.check_state(), Some(CheckState::Pending));
    assert_eq!(
        trigger(paused).as_deref(),
        Some("on push to feature/BCAT-5931")
    );
    let steps: Vec<RawStep> = recorded(include_str!(
        "../../../tests/bitbucket/pipeline-steps-paused.json"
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
    let branch = json!({"type": "pipeline_ref_target", "ref_type": "branch", "ref_name": "main"});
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
    let pull =
        json!({"type": "pipeline_pullrequest_target", "source": "feature", "destination": "main"});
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
        recorded(include_str!("../../../tests/bitbucket/pipelines.json"));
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
