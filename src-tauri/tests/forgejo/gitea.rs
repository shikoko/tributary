//! Gitea's Actions on a server with a runner (`.github/scripts/forgejo.sh gitea`): why a job
//! failed or was cancelled, and running jobs again.

use tributary_lib::ci_log::{self, LogLineKind};

use super::actions::{checks_once, finished, named, push};
use super::*;

/// A build that breaks twice before it passes, a job that waits for it, and one that's
/// still running when it's cancelled.
const CHECKS: &str = r#"name: Checks
on: push
jobs:
  build:
    runs-on: tests
    steps:
      - name: Get ready
        run: |
          echo Getting ready
          sleep 2
      - name: Compile
        run: |
          echo Compiling, attempt ${{ github.run_attempt }}
          if [ ${{ github.run_attempt }} -lt 3 ]; then
            echo "::error file=lantern.rs,line=3::The lantern went out"
            exit 3
          fi
      - name: Tidy up
        run: echo Tidying
  publish:
    needs: build
    runs-on: tests
    steps:
      - run: echo Publishing
"#;

/// Two jobs, one of which goes on until it's cancelled.
const SLOW: &str = r#"name: Slow
on: push
jobs:
  build:
    runs-on: tests
    steps:
      - run: exit 3
  wait:
    runs-on: tests
    steps:
      - name: Wait for the tide
        run: sleep 60
"#;

#[test]
#[ignore = "needs a Gitea server"]
fn gitea_says_why_a_job_failed_and_runs_it_again() {
    let server = Server::from_env();
    common::sign_ins_kept_apart();
    let host = server.host.as_str();
    let name = format!("lighthouse-{}", std::process::id());
    server.api(
        &server.maya,
        Method::POST,
        "/user/repos",
        json!({ "name": name, "auto_init": true, "default_branch": "main" }),
    );
    let mut repo = TempRepo::empty("gitea-actions");
    let address = format!("https://{host}/maya/{name}.git");
    repo.git(&["clone", "--quiet", &address, "."]);
    let commit = push(&server, &mut repo, "ci/checks", ".gitea", CHECKS);

    // Signed out, a public repository says which job failed, and not why.
    let found = checks_once(&repo, &commit, finished(2));
    assert!(!found.can_rerun);
    let broken = named(&found, "build");
    assert_eq!(broken.state, Some(CheckState::Failure));
    assert_eq!(named(&found, "publish").state, None);
    let log = wait(ci_log::check_log(repo.path(), broken.url.clone().unwrap())).unwrap();
    assert!(log.missing.unwrap().starts_with("Sign in to"));

    wait(account::sign_in(host, &server.maya)).unwrap();
    let found = wait(ci::commit_checks(repo.path(), commit.clone())).unwrap();
    assert!(found.can_rerun);
    let page = named(&found, "build").url.clone().unwrap();
    let log = wait(ci_log::check_log(repo.path(), page.clone())).unwrap();
    let steps: Vec<_> = log
        .steps
        .iter()
        .map(|step| (step.name.as_str(), step.state))
        .collect();
    assert_eq!(
        steps,
        [
            ("Get ready", Some(CheckState::Success)),
            ("Compile", Some(CheckState::Failure)),
            ("Tidy up", None),
        ]
    );
    assert_eq!(log.step.as_deref(), Some("Compile"));
    let has = |text: &str| log.lines.iter().find(|line| line.text == text);
    assert!(has("Compiling, attempt 1").is_some(), "{:?}", log.lines);
    let error = has("lantern.rs:3: The lantern went out");
    assert_eq!(error.map(|line| line.kind), Some(LogLineKind::Error));
    // Only that step's lines.
    assert!(has("Getting ready").is_none(), "{:?}", log.lines);
    assert!(log.can_rerun && log.missing.is_none());

    // The one job runs again, and breaks again.
    assert_eq!(
        wait(ci_log::rerun_job(repo.path(), page)).unwrap(),
        "Running the job again"
    );
    std::thread::sleep(Duration::from_secs(1));
    let found = checks_once(&repo, &commit, finished(2));
    let page = named(&found, "build").url.clone().unwrap();
    let log = wait(ci_log::check_log(repo.path(), page)).unwrap();
    assert!(
        log.lines
            .iter()
            .any(|line| line.text == "Compiling, attempt 2"),
        "{:?}",
        log.lines
    );

    // All the failed ones, and the job that waited for them.
    assert_eq!(
        wait(ci::rerun_failed(repo.path(), commit.clone())).unwrap(),
        "Running the failed jobs again"
    );
    let found = checks_once(&repo, &commit, |found| {
        finished(2)(found) && named(found, "publish").state.is_some()
    });
    assert!(
        found
            .checks
            .iter()
            .all(|check| check.state == Some(CheckState::Success)),
        "{:?}",
        found.checks
    );

    // Gitea runs nothing again while another job of the run goes on.
    let commit = push(&server, &mut repo, "ci/slow", ".gitea", SLOW);
    let found = checks_once(&repo, &commit, |found| {
        found
            .checks
            .iter()
            .any(|check| check.state == Some(CheckState::Failure))
    });
    let page = named(&found, "build").url.clone().unwrap();
    let refused = wait(ci_log::rerun_job(repo.path(), page)).unwrap_err();
    assert!(refused.to_string().contains("still running"), "{refused}");
    let runs = format!("/repos/maya/{name}/actions/runs");
    let run = server.api(
        &server.maya,
        Method::GET,
        &format!("{runs}?head_sha={commit}"),
        Value::Null,
    );
    let cancel = format!("{runs}/{}/cancel", run["workflow_runs"][0]["id"]);
    server.api(&server.maya, Method::POST, &cancel, Value::Null);
    let found = checks_once(&repo, &commit, finished(2));
    let waited = named(&found, "wait");
    assert_eq!(waited.state, Some(CheckState::Cancelled));
    let log = wait(ci_log::check_log(repo.path(), waited.url.clone().unwrap())).unwrap();
    assert_eq!(log.step.as_deref(), Some("Wait for the tide"), "{log:?}");
    assert_eq!(
        wait(ci::rerun_failed(repo.path(), commit)).unwrap(),
        "Running the failed and cancelled jobs again"
    );
    server.api(&server.maya, Method::POST, &cancel, Value::Null);
}
