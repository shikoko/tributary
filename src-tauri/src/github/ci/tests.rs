use super::*;

fn run(status: &str, conclusion: Option<&str>) -> Context {
    Context {
        status: Some(status.into()),
        conclusion: conclusion.map(Into::into),
        status_state: None,
    }
}

#[test]
fn a_cancelled_build_is_cancelled_not_failed() {
    let done = |conclusion| run("COMPLETED", Some(conclusion));
    // A build replaced by a newer one: cancelled, grey.
    assert_eq!(
        contexts_state(&[done("SUCCESS"), done("CANCELLED")]),
        Some(CheckState::Cancelled)
    );
    // Something that really failed still fails, and running still runs.
    assert_eq!(
        contexts_state(&[done("CANCELLED"), done("FAILURE")]),
        Some(CheckState::Failure)
    );
    assert_eq!(
        contexts_state(&[done("CANCELLED"), run("IN_PROGRESS", None)]),
        Some(CheckState::Pending)
    );
    assert_eq!(
        contexts_state(&[done("SUCCESS"), done("SKIPPED")]),
        Some(CheckState::Success)
    );
    // Commit statuses count too.
    let status = Context {
        status_state: Some("ERROR".into()),
        ..Context::default()
    };
    assert_eq!(
        contexts_state(&[done("SUCCESS"), status]),
        Some(CheckState::Failure)
    );
    assert_eq!(contexts_state(&[]), None);
}

#[test]
fn asks_for_many_commits_in_one_query() {
    let shas = vec!["a".repeat(40), "not-an-id".into(), "b".repeat(40)];
    let asked = query("studio/feast", &shas).unwrap();
    assert!(asked.starts_with("query { repository(owner: \"studio\", name: \"feast\")"));
    assert!(asked.contains(&format!("c0: object(oid: \"{}\")", "a".repeat(40))));
    assert!(asked.contains(&format!("c2: object(oid: \"{}\")", "b".repeat(40))));
    assert!(!asked.contains("not-an-id"));
    assert!(query(r#"studio/fe"ast"#, &shas).is_none());
    assert_eq!(rollup_state("EXPECTED"), Some(CheckState::Pending));
}

fn workflow_run(id: u64, workflow_id: u64, event: &str, conclusion: Option<&str>) -> Run {
    Run {
        id,
        conclusion: conclusion.map(Into::into),
        workflow_id,
        event: event.into(),
    }
}

#[test]
fn runs_again_each_workflows_latest_run_that_failed_or_was_cancelled() {
    let ids = |runs: Vec<Run>| -> Vec<u64> {
        runs_to_rerun(runs).into_iter().map(|run| run.id).collect()
    };
    assert_eq!(
        ids(vec![
            // Checks on a pull request: run twice (its description edited); the first was
            // cancelled by the second, which passed. Nothing to run again there.
            workflow_run(10, 1, "pull_request", Some("cancelled")),
            workflow_run(12, 1, "pull_request", Some("success")),
            // Build on the push: no machine was free for a job (GitHub calls it failed).
            workflow_run(11, 2, "push", Some("failure")),
            // The same workflow for another reason is a run of its own.
            workflow_run(13, 1, "push", Some("cancelled")),
            // Still running, and one that ran out of time.
            workflow_run(14, 3, "push", None),
            workflow_run(15, 4, "push", Some("timed_out")),
            workflow_run(16, 5, "push", Some("skipped")),
        ]),
        [15, 13, 11]
    );
    assert!(ids(Vec::new()).is_empty());
}

fn job(id: u64, conclusion: Option<&str>) -> RunJob {
    RunJob {
        id,
        conclusion: conclusion.map(Into::into),
    }
}

#[test]
fn tells_failed_jobs_from_cancelled_ones() {
    let none = HashSet::new();
    // As seen on Tributary's own checks: macOS had no machine free, the rest passed.
    let no_machine = [
        job(1, Some("success")),
        job(2, Some("cancelled")),
        job(3, Some("success")),
    ];
    assert_eq!(failed_and_cancelled(&no_machine, &none), (false, true));
    let both = [job(1, Some("failure")), job(2, Some("cancelled"))];
    assert_eq!(failed_and_cancelled(&both, &none), (true, true));
    assert_eq!(
        failed_and_cancelled(&[job(1, Some("timed_out")), job(2, Some("skipped"))], &none),
        (true, false)
    );
    // Cancelled because it ran out of time: the checks call it failed.
    let out_of_time = HashSet::from([2]);
    assert_eq!(
        failed_and_cancelled(&no_machine, &out_of_time),
        (true, false)
    );
    // Cancelled before any job started: nothing to run again.
    assert_eq!(failed_and_cancelled(&[], &none), (false, false));
    assert_eq!(
        failed_and_cancelled(&[job(1, Some("success")), job(2, None)], &none),
        (false, false)
    );
}
