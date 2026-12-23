use super::workflow_file::{fits, literal_parts};
use super::*;

const BUILD: &str = r#"
name: Build
on:
  push:
    branches: [develop, main]
jobs:
  version:
    name: Version
    runs-on: ubuntu-24.04
    steps:
      - run: 'echo "needs: nothing, this is a step"'
  build:
    name: ${{ matrix.name }}
    needs: version
    strategy:
      matrix:
        include:
          - name: Linux
          - name: macOS
  flatpak:
    name: Flatpak
    needs: [version, build]
  check:
    name: Flatpak starts
    needs:
      - flatpak
  analyze:
    name: Analyze (${{ matrix.language }})
    strategy:
      matrix:
        language: [rust, python]
  test:
    strategy:
      matrix:
        os: [linux, windows]
  deploy:
    uses: ./.github/workflows/deploy.yml
    needs: [build, nowhere]
"#;

fn job(name: &str) -> Job {
    Job {
        name: name.into(),
        state: Some(CheckState::Success),
        url: None,
        started_at: None,
        finished_at: None,
        steps_done: 0,
        steps: 0,
        step: None,
        why: None,
    }
}

#[test]
fn says_why_a_job_stopped() {
    let said = |message: &str| stopped(&[message.to_string()]);
    assert_eq!(
        said("The job was not acquired by Runner of type hosted even after multiple attempts"),
        Some((
            CheckState::Cancelled,
            "GitHub had no machine free to run it".into()
        ))
    );
    assert_eq!(
        said(
            "The job running on runner GitHub Actions 12 has exceeded the maximum execution time of 15 minutes."
        ),
        Some((
            CheckState::Failure,
            "Ran out of time after 15 minutes".into()
        ))
    );
    assert_eq!(
        said("Due to capacity constraints, jobs may experience longer queue times."),
        None
    );
    assert_eq!(stopped(&[]), None);
}

#[test]
fn calls_a_run_failed_only_when_a_job_failed() {
    let with = |states: &[Option<CheckState>]| {
        states
            .iter()
            .map(|state| Job {
                state: *state,
                ..job("x")
            })
            .collect::<Vec<_>>()
    };
    let failure = Some(CheckState::Failure);
    let cancelled = Some(CheckState::Cancelled);
    let success = Some(CheckState::Success);
    // Passed, one stopped, one skipped: cancelled, not failed.
    assert_eq!(
        as_its_jobs(failure, &with(&[success, cancelled, None])),
        cancelled
    );
    // A job failed (or ran out of time): failed.
    assert_eq!(
        as_its_jobs(failure, &with(&[success, failure, cancelled])),
        failure
    );
    // Nothing to go by, or GitHub's own word isn't failed: as GitHub says.
    assert_eq!(as_its_jobs(failure, &[]), failure);
    assert_eq!(as_its_jobs(success, &with(&[success])), success);
    assert_eq!(
        as_its_jobs(cancelled, &with(&[success, cancelled])),
        cancelled
    );
}

#[test]
fn reads_a_workflow_files_jobs_and_what_each_waits_for() {
    let jobs = file_jobs(BUILD);
    let ids: Vec<&str> = jobs.iter().map(|job| job.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "version", "build", "flatpak", "check", "analyze", "test", "deploy"
        ]
    );
    assert_eq!(jobs[0].needs, Vec::<String>::new());
    assert_eq!(jobs[1].needs, ["version"]);
    assert_eq!(jobs[2].needs, ["version", "build"]);
    assert_eq!(jobs[3].needs, ["flatpak"]);
    assert!(jobs[1].matrix && !jobs[2].matrix && jobs[5].matrix);
    assert!(jobs[6].calls);
    assert_eq!(jobs[1].name.as_deref(), Some("${{ matrix.name }}"));
    assert!(file_jobs("not: [valid").is_empty());
    assert!(file_jobs("on: push").is_empty());
}

#[test]
fn groups_jobs_by_the_workflow_job_they_ran_for() {
    let file = file_jobs(BUILD);
    let jobs = [
        "Version",
        "Linux",
        "macOS",
        "Analyze (rust)",
        "Analyze (python)",
        "test (linux)",
        "deploy / upload",
        "Docs",
    ]
    .map(job)
    .to_vec();
    let groups = groups(&file, jobs);
    let names = |key: &str| -> Vec<String> {
        groups
            .iter()
            .find(|group| group.key == key)
            .map(|group| group.jobs.iter().map(|job| job.name.clone()).collect())
            .unwrap_or_default()
    };
    assert_eq!(names("version"), ["Version"]);
    // A name that's all expression takes what nothing else does ("Docs" too: a matrix
    // value could be anything).
    assert_eq!(names("build"), ["Linux", "macOS", "Docs"]);
    assert_eq!(names("analyze"), ["Analyze (rust)", "Analyze (python)"]);
    assert_eq!(names("test"), ["test (linux)"]);
    assert_eq!(names("deploy"), ["deploy / upload"]);
    // Waiting: no jobs yet, but there, with what it waits for.
    let flatpak = groups.iter().find(|group| group.key == "flatpak").unwrap();
    assert!(flatpak.jobs.is_empty());
    assert_eq!(flatpak.needs, ["version", "build"]);
    // Needs of jobs that aren't in the file are left out.
    assert_eq!(
        groups
            .iter()
            .find(|group| group.key == "deploy")
            .unwrap()
            .needs,
        ["build"]
    );
    // Names: without expressions, or the id.
    let name = |key: &str| {
        groups
            .iter()
            .find(|group| group.key == key)
            .unwrap()
            .name
            .clone()
    };
    assert_eq!(name("build"), "build");
    assert_eq!(name("analyze"), "Analyze");
    assert_eq!(name("check"), "Flatpak starts");
    assert_eq!(name("test"), "test");
}

#[test]
fn groups_jobs_without_a_workflow_file_by_their_name() {
    // CodeQL's default setup, and "Lint (strict)" with no job of its own in the file.
    let jobs = [
        "Analyze (actions)",
        "Analyze (rust)",
        "Lint (strict)",
        "Docs",
    ]
    .map(job)
    .to_vec();
    let groups = groups(&[], jobs);
    let shown: Vec<(String, usize, bool)> = groups
        .iter()
        .map(|group| (group.name.clone(), group.jobs.len(), group.matrix))
        .collect();
    assert_eq!(
        shown,
        [
            ("Analyze".into(), 2, true),
            ("Lint".into(), 1, false),
            ("Docs".into(), 1, false)
        ]
    );
}

#[test]
fn fills_in_expressions_only_where_something_is() {
    let parts = literal_parts("Build (${{ matrix.os }}, ${{ matrix.arch }})");
    assert_eq!(parts, ["Build (", ", ", ")"]);
    assert!(fits(&parts, "Build (linux, arm64)"));
    assert!(!fits(&parts, "Build (linux)"));
    assert!(!fits(&parts, "Build (, )"));
    assert!(!fits(&parts, "Test (linux, arm64)"));
    assert!(fits(&literal_parts("${{ matrix.name }}"), "Anything"));
    assert!(!fits(&literal_parts("${{ matrix.name }}"), ""));
}

#[test]
fn names_githubs_own_workflows_for_their_path() {
    let named =
        |name, path, event| name_and_trigger(Some(name), Some(path), event, Some("develop"));
    assert_eq!(
        named("Build", ".github/workflows/build.yml", "push"),
        ("Build".into(), Some("on push to develop".into()))
    );
    assert_eq!(
        named(
            "Push on develop",
            "dynamic/github-code-scanning/codeql",
            "dynamic"
        ),
        ("CodeQL".into(), Some("on push to develop".into()))
    );
    assert_eq!(
        named(
            "Something else",
            "dynamic/pages/pages-build-deployment",
            "dynamic"
        ),
        ("Pages build deployment".into(), None)
    );
}

#[test]
fn keeps_each_workflows_latest_run() {
    let run = |id: u64, workflow_id: u64, event: &str| RawRun {
        id,
        name: None,
        path: None,
        event: event.into(),
        head_branch: None,
        status: None,
        conclusion: None,
        html_url: None,
        run_started_at: None,
        updated_at: None,
        workflow_id,
        check_suite_id: id,
    };
    let kept: Vec<u64> = latest_runs(vec![
        run(1, 7, "push"),
        run(3, 7, "push"),
        run(2, 7, "pull_request"),
        run(4, 8, "push"),
    ])
    .iter()
    .map(|run| run.id)
    .collect();
    assert_eq!(kept, [4, 3, 2]);
}

#[test]
fn puts_a_matrixs_numbered_jobs_together() {
    // Forgejo's names for a matrix whose `name:` says nothing of it; "test-2" is a job of
    // its own.
    let file = file_jobs(
        "jobs:\n  tests:\n    name: Tests\n    strategy:\n      matrix:\n        os: [linux, mac, windows]\n  test:\n    strategy:\n      matrix:\n        os: [linux]\n  test-2:\n    needs: test\n  lint:\n    name: Lint\n",
    );
    let names = [
        "Tests",
        "Tests-1",
        "Tests-2",
        "test (linux)",
        "test-2",
        "Lint-1",
    ];
    let found: Vec<(String, Vec<String>)> = groups(&file, names.map(job).to_vec())
        .into_iter()
        .map(|group| {
            let jobs = group.jobs.into_iter().map(|job| job.name).collect();
            (group.key, jobs)
        })
        .collect();
    let found: Vec<(&str, Vec<&str>)> = found
        .iter()
        .map(|(key, jobs)| (key.as_str(), jobs.iter().map(String::as_str).collect()))
        .collect();
    assert_eq!(
        found,
        [
            ("tests", vec!["Tests", "Tests-1", "Tests-2"]),
            ("test", vec!["test (linux)"]),
            ("test-2", vec!["test-2"]),
            ("lint", vec![]),
            ("job:Lint-1", vec!["Lint-1"]),
        ]
    );
}

#[test]
fn reads_a_workflows_name() {
    assert_eq!(file_name(BUILD).as_deref(), Some("Build"));
    assert_eq!(file_name("on: push\njobs: {}"), None);
    assert_eq!(file_name("name: ''"), None);
    assert_eq!(file_name(""), None);
    assert_eq!(file_name("name: [broken"), None);
}
