//! A commit's pipeline, its failed step's log, and running it again.

use super::*;

/// A commit's pipeline: its steps, why its tests failed, running it again, and reading it
/// stopped or while it fails.
pub(super) fn pipelines(bitbucket: &StandIn, repo: &TempRepo) {
    // A commit's pipeline: its steps, those side by side from its bitbucket-pipelines.yml.
    let runs = wait(tributary_lib::ci::commit_runs(
        repo.path(),
        PIPELINE_COMMIT.into(),
    ))
    .unwrap();
    assert!(runs.signed_in);
    assert_eq!(runs.runs.len(), 1);
    let run = &runs.runs[0];
    assert_eq!(run.name, "Pipeline #189");
    assert_eq!(run.state, Some(CheckState::Failure));
    assert_eq!(
        run.groups
            .iter()
            .map(|group| group.jobs.len())
            .collect::<Vec<_>>(),
        [1, 3, 1]
    );
    let test = run.groups[1]
        .jobs
        .iter()
        .find(|job| job.name == "Test")
        .unwrap();
    assert_eq!(test.state, Some(CheckState::Failure));
    let step_url = test.url.clone().unwrap();
    assert!(
        step_url.starts_with(
            "https://bitbucket.org/northwind/atlas-ui/pipelines/results/189/steps/%7B"
        )
    );
    let asked = paths(&bitbucket.asked());
    assert!(
        asked.contains(&format!(
            "GET /repositories/northwind/atlas-ui/src/{PIPELINE_COMMIT}/bitbucket-pipelines.yml"
        )),
        "{asked:?}"
    );

    // Why its tests failed: the step's log, split by its commands.
    let why = wait(tributary_lib::ci_log::check_log(
        repo.path(),
        step_url.clone(),
    ))
    .unwrap();
    assert_eq!(why.missing, None);
    assert!(why.can_rerun);
    assert_eq!(
        why.step.as_deref(),
        Some("pytest test/test.py --verbose --capture=no")
    );
    assert_eq!(why.steps[0].name, "Build setup");
    assert!(paths(&bitbucket.asked()).last().unwrap().ends_with("/log"));

    // Running it again: the whole pipeline, on the same commit and branch.
    let again = wait(tributary_lib::ci_log::rerun_job(
        repo.path(),
        step_url.clone(),
    ))
    .unwrap();
    assert_eq!(again, "Running the pipeline again, as #190");
    let sent = bitbucket
        .asked()
        .into_iter()
        .find(|asked| asked.method == "POST")
        .unwrap();
    assert_eq!(sent.path, "/repositories/northwind/atlas-ui/pipelines/");
    assert_eq!(sent.body["target"]["commit"]["hash"], PIPELINE_COMMIT);
    assert_eq!(sent.body["target"]["ref_name"], "master");
    assert!(sent.body["target"].get("links").is_none());
    let failed = wait(tributary_lib::ci::rerun_failed(
        repo.path(),
        PIPELINE_COMMIT.into(),
    ))
    .unwrap();
    assert_eq!(failed, "Running the failed pipeline again");
    bitbucket.asked();

    // The same pipeline stopped while its tests ran: cancelled, not failed, and it can be
    // run again all the same.
    bitbucket.switch(|switches| switches.ended = Ended::Stopped);
    let runs = wait(tributary_lib::ci::commit_runs(
        repo.path(),
        PIPELINE_COMMIT.into(),
    ))
    .unwrap();
    assert!(runs.can_rerun);
    let run = &runs.runs[0];
    assert_eq!(run.state, Some(CheckState::Cancelled));
    let test = run.groups[1]
        .jobs
        .iter()
        .find(|job| job.name == "Test")
        .unwrap();
    assert_eq!(test.state, Some(CheckState::Cancelled));
    // Where it was stopped: the command it was on (its last), marked as stopped.
    let why = wait(tributary_lib::ci_log::check_log(
        repo.path(),
        test.url.clone().unwrap(),
    ))
    .unwrap();
    assert!(why.can_rerun);
    assert_eq!(
        why.step.as_deref(),
        Some("pytest test/test.py --verbose --capture=no")
    );
    assert_eq!(
        why.steps.iter().map(|step| step.state).collect::<Vec<_>>(),
        [
            Some(CheckState::Success),
            Some(CheckState::Success),
            Some(CheckState::Success),
            Some(CheckState::Cancelled)
        ]
    );
    bitbucket.asked();
    let again = wait(tributary_lib::ci::rerun_failed(
        repo.path(),
        PIPELINE_COMMIT.into(),
    ))
    .unwrap();
    assert_eq!(again, "Running the cancelled pipeline again");
    let sent = bitbucket
        .asked()
        .into_iter()
        .find(|asked| asked.method == "POST")
        .unwrap();
    assert_eq!(sent.path, "/repositories/northwind/atlas-ui/pipelines/");
    assert_eq!(sent.body["target"]["commit"]["hash"], PIPELINE_COMMIT);

    // Read the moment its tests failed, before Bitbucket says how they or the pipeline went:
    // still running, as far as anyone can tell, so their steps are asked for again next time.
    bitbucket.switch(|switches| switches.ended = Ended::StepNoResultYet);
    let runs = wait(tributary_lib::ci::commit_runs(
        repo.path(),
        PIPELINE_COMMIT.into(),
    ))
    .unwrap();
    let run = &runs.runs[0];
    assert_eq!(run.state, Some(CheckState::Pending));
    assert_eq!(run.finished_at, None);
    // A moment later the step says it failed, though the pipeline doesn't yet: it failed,
    // not stopped, and running it again runs a failed pipeline again.
    bitbucket.switch(|switches| switches.ended = Ended::NoResultYet);
    let runs = wait(tributary_lib::ci::commit_runs(
        repo.path(),
        PIPELINE_COMMIT.into(),
    ))
    .unwrap();
    assert!(runs.can_rerun);
    let run = &runs.runs[0];
    assert_eq!(run.state, Some(CheckState::Failure));
    assert!(run.finished_at.is_some());
    let test = run.groups[1]
        .jobs
        .iter()
        .find(|job| job.name == "Test")
        .unwrap();
    assert_eq!(test.state, Some(CheckState::Failure));
    bitbucket.asked();
    let again = wait(tributary_lib::ci::rerun_failed(
        repo.path(),
        PIPELINE_COMMIT.into(),
    ))
    .unwrap();
    assert_eq!(again, "Running the failed pipeline again");
    assert_eq!(
        bitbucket
            .asked()
            .into_iter()
            .filter(|asked| asked.method == "POST")
            .map(|asked| asked.path)
            .collect::<Vec<_>>(),
        ["/repositories/northwind/atlas-ui/pipelines/"]
    );
    bitbucket.switch(|switches| switches.ended = Ended::Failed);
}
