use super::*;

#[test]
fn reads_checks_and_statuses() {
    let runs: RawCheckRuns = serde_json::from_str(
        r#"{"check_runs": [
              {"name": "build", "status": "completed", "conclusion": "success", "html_url": "https://github.com/a/b/runs/1",
               "started_at": "2026-11-10T10:00:00Z", "completed_at": "2026-11-10T10:02:13Z"},
              {"name": "test", "status": "in_progress", "conclusion": null, "html_url": null, "details_url": "https://ci.example.com/2",
               "started_at": "2026-11-10T10:00:05Z", "completed_at": null},
              {"name": "deploy", "status": "completed", "conclusion": "skipped"},
              {"name": "package", "status": "queued", "conclusion": null, "started_at": "2026-11-10T10:00:00Z"}
            ]}"#,
    )
    .unwrap();
    let checks: Vec<Check> = runs.check_runs.into_iter().map(run_check).collect();
    assert_eq!(checks[0].state, Some(CheckState::Success));
    assert_eq!(checks[1].state, Some(CheckState::Pending));
    assert_eq!(checks[1].url.as_deref(), Some("https://ci.example.com/2"));
    assert_eq!(checks[2].state, None);
    // How long they took, or have been running.
    assert_eq!(
        checks[0].finished_at.as_deref(),
        Some("2026-11-10T10:02:13Z")
    );
    assert_eq!(
        checks[1].started_at.as_deref(),
        Some("2026-11-10T10:00:05Z")
    );
    assert_eq!(checks[1].finished_at, None);
    // Waiting for a runner: queued, not running yet.
    assert_eq!(checks[3].state, Some(CheckState::Pending));
    assert_eq!(checks[3].detail.as_deref(), Some("Queued"));
    assert_eq!(checks[3].started_at, None);
    let status = status_check(RawStatus {
        context: "ci/jenkins".into(),
        state: "error".into(),
        target_url: Some(String::new()),
        description: Some("Build broke".into()),
        created_at: Some("2026-11-10T10:00:00Z".into()),
        updated_at: Some("2026-11-10T10:04:00Z".into()),
    });
    assert_eq!(status.finished_at.as_deref(), Some("2026-11-10T10:04:00Z"));
    assert_eq!(status.state, Some(CheckState::Failure));
    assert_eq!(status.url, None);
    assert_eq!(status.detail.as_deref(), Some("Build broke"));
}

#[test]
fn groups_checks_by_their_workflow_run() {
    let runs: RawCheckRuns = serde_json::from_str(
        r#"{"check_runs": [
              {"name": "macOS", "status": "in_progress", "check_suite": {"id": 11}, "app": {"name": "GitHub Actions"}},
              {"name": "Rust (Linux)", "status": "in_progress", "check_suite": {"id": 12}, "app": {"name": "GitHub Actions"}},
              {"name": "Preview", "status": "completed", "conclusion": "success", "check_suite": {"id": 13}, "app": {"name": "Vercel"}}
            ]}"#,
    )
    .unwrap();
    let mut checks: Vec<Check> = runs.check_runs.into_iter().map(run_check).collect();
    let found: RawWorkflowRuns = serde_json::from_str(
        r#"{"workflow_runs": [
              {"name": "Build", "event": "push", "head_branch": "develop", "check_suite_id": 11},
              {"name": "Checks", "event": "pull_request", "head_branch": "develop", "check_suite_id": 12}
            ]}"#,
    )
    .unwrap();
    name_runs(&mut checks, found.workflow_runs);
    let groups: Vec<(Option<&str>, Option<&str>)> = checks
        .iter()
        .map(|check| (check.workflow.as_deref(), check.trigger.as_deref()))
        .collect();
    assert_eq!(
        groups,
        [
            (Some("Build"), Some("on push to develop")),
            (Some("Checks"), Some("on the pull request")),
            // Not a GitHub Actions run: the app that ran it.
            (Some("Vercel"), None),
        ]
    );
    assert_eq!(trigger("workflow_dispatch", Some("main")), "run by hand");

    // The same workflow run twice on the pull request (opened, then its description
    // edited): only the later run's job is kept; a run on push is something else.
    let footer = |suite: u64, trigger: &str| Check {
        name: "footer".into(),
        workflow: Some("Tidy pull requests".into()),
        trigger: Some(trigger.into()),
        suite: Some(suite),
        ..Check::default()
    };
    let mut twice = vec![
        footer(20, "on the pull request"),
        footer(31, "on the pull request"),
        footer(25, "on push to develop"),
        Check {
            name: "ci/jenkins".into(),
            ..Check::default()
        },
    ];
    keep_latest_runs(&mut twice);
    let kept: Vec<(Option<u64>, &str)> = twice
        .iter()
        .map(|check| (check.suite, check.name.as_str()))
        .collect();
    assert_eq!(
        kept,
        [
            (Some(31), "footer"),
            (Some(25), "footer"),
            (None, "ci/jenkins")
        ]
    );
    assert_eq!(
        trigger("repository_dispatch", None),
        "on repository dispatch"
    );
}
