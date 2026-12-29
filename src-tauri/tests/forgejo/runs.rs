//! A commit's Forgejo Actions runs on a server with a runner, as graphs: while they go on,
//! once they're done, and those a push didn't start.

use tributary_lib::ci::{CommitRuns, Run};

use super::actions::{PATIENCE, push};
use super::*;

/// A build that takes a while, tests on two systems named the same, and a job after both.
const RELEASE: &str = r#"name: Release
on: [push, workflow_dispatch]
jobs:
  build:
    name: Build
    runs-on: tests
    steps:
      - name: Compile
        run: sleep 5
      - name: Pack
        run: echo Packing
  test:
    name: Tests
    needs: build
    runs-on: tests
    strategy:
      matrix:
        os: [linux, mac]
    steps:
      - run: echo Testing on ${{ matrix.os }}
  publish:
    needs: [build, test]
    runs-on: tests
    steps:
      - run: echo Publishing
"#;

/// Runs for the pull request's base, whose workflow and commit it has.
const WELCOME: &str = r#"name: Welcome
on: pull_request_target
jobs:
  greet:
    runs-on: tests
    steps:
      - run: echo Hello
"#;

/// The commit's runs, asked for until `ready` says so.
fn runs_once(repo: &TempRepo, commit: &str, ready: impl Fn(&CommitRuns) -> bool) -> CommitRuns {
    let started = Instant::now();
    loop {
        let found = wait(ci::commit_runs(repo.path(), commit.to_owned())).unwrap();
        if ready(&found) {
            return found;
        }
        assert!(started.elapsed() < PATIENCE, "{found:?}");
        std::thread::sleep(Duration::from_millis(300));
    }
}

/// `count` runs, all passed.
fn passed(count: usize) -> impl Fn(&CommitRuns) -> bool {
    move |found| {
        let states = found.runs.iter().map(|run| run.state);
        found.runs.len() == count
            && states
                .filter(|state| *state == Some(CheckState::Success))
                .count()
                == count
    }
}

/// Each group's key and name, the groups it waits for, and its jobs' names.
fn drawn(run: &Run) -> Vec<(&str, &str, Vec<&str>, Vec<&str>)> {
    run.groups
        .iter()
        .map(|group| {
            (
                group.key.as_str(),
                group.name.as_str(),
                group.needs.iter().map(String::as_str).collect(),
                group.jobs.iter().map(|job| job.name.as_str()).collect(),
            )
        })
        .collect()
}

#[test]
#[ignore = "needs a Forgejo server"]
fn server_draws_a_commits_runs() {
    let server = Server::from_env();
    common::sign_ins_kept_apart();
    let name = format!("harbour-{}", std::process::id());
    server.api(
        &server.maya,
        Method::POST,
        "/user/repos",
        json!({ "name": name, "auto_init": true, "default_branch": "main" }),
    );
    let mut repo = TempRepo::empty("forgejo-runs");
    let address = format!("https://{}/maya/{name}.git", server.host);
    repo.git(&["clone", "--quiet", &address, "."]);
    wait(account::sign_in(&server.host, &server.maya)).unwrap();
    std::fs::create_dir_all(repo.path().join(".forgejo/workflows")).unwrap();
    repo.commit(".forgejo/workflows/welcome.yml", WELCOME);
    repo.git(&["push", "--quiet", "origin", "main"]);
    let commit = push(&server, &mut repo, "ci/release", ".forgejo", RELEASE);

    // While it builds: how far it is, and the jobs that wait for it, without any yet.
    let found = runs_once(&repo, &commit, |found| {
        let job = found.runs.first().and_then(|run| run.groups.first());
        job.and_then(|group| group.jobs.first())
            .is_some_and(|job| job.step.as_deref() == Some("Compile"))
    });
    assert_eq!((found.forge, found.others.len()), (Forge::Forgejo, 0));
    assert!(found.signed_in && !found.can_rerun);
    let run = &found.runs[0];
    assert_eq!(
        (run.name.as_str(), run.trigger.as_deref(), run.state),
        (
            "Release",
            Some("on push to ci/release"),
            Some(CheckState::Pending)
        )
    );
    assert!(run.started_at.is_some() && run.finished_at.is_none());
    let page = format!("https://{}/maya/{name}/actions/runs/1", server.host);
    assert_eq!(run.url.as_deref(), Some(page.as_str()));
    let waiting = |jobs: [Vec<&'static str>; 3]| {
        let [build, test, publish] = jobs;
        vec![
            ("build", "Build", vec![], build),
            ("test", "Tests", vec!["build"], test),
            ("publish", "publish", vec!["build", "test"], publish),
        ]
    };
    assert_eq!(drawn(run), waiting([vec!["Build"], vec![], vec![]]));
    let build = &run.groups[0].jobs[0];
    assert_eq!((build.steps_done, build.steps), (1, 4));
    assert!(build.started_at.is_some() && build.finished_at.is_none());

    // Once it's done, with how long each took.
    let done = waiting([vec!["Build"], vec!["Tests", "Tests-1"], vec!["publish"]]);
    let found = runs_once(&repo, &commit, passed(1));
    let run = &found.runs[0];
    assert_eq!(drawn(run), done);
    assert!(run.finished_at.is_some());
    for job in run.groups.iter().flat_map(|group| &group.jobs) {
        assert_eq!(job.state, Some(CheckState::Success), "{job:?}");
        assert!(
            job.started_at.is_some() && job.finished_at.is_some(),
            "{job:?}"
        );
    }
    // Its jobs' pages say why one failed, and run it again.
    let first = run.groups[1].jobs[1].url.as_deref();
    assert_eq!(first, Some(format!("{page}/jobs/2").as_str()));

    // Run by hand, which sets no status on the commit; and for a pull request's base, whose
    // run has another commit.
    server.api(
        &server.maya,
        Method::POST,
        &format!("/repos/maya/{name}/actions/workflows/checks.yml/dispatches"),
        json!({ "ref": "ci/release" }),
    );
    server.api(
        &server.maya,
        Method::POST,
        &format!("/repos/maya/{name}/pulls"),
        json!({ "head": "ci/release", "base": "main", "title": "Release from here" }),
    );
    let found = runs_once(&repo, &commit, passed(3));
    let runs: Vec<_> = found
        .runs
        .iter()
        .map(|run| {
            (
                run.name.as_str(),
                run.trigger.as_deref().unwrap_or_default(),
            )
        })
        .collect();
    for wanted in [
        ("Release", "on push to ci/release"),
        ("Release", "run by hand"),
        ("Welcome", "on the pull request"),
    ] {
        assert!(runs.contains(&wanted), "{runs:?}");
    }
    let by_hand = found
        .runs
        .iter()
        .find(|run| run.trigger.as_deref() == Some("run by hand"))
        .unwrap();
    assert_eq!(drawn(by_hand), done);
    for job in by_hand.groups.iter().flat_map(|group| &group.jobs) {
        assert!(
            job.started_at.is_some() && job.finished_at.is_some(),
            "{job:?}"
        );
    }
}
