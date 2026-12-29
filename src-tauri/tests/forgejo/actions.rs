//! Forgejo Actions on a server with a runner: why a job failed, and running jobs again.

use tributary_lib::ci::CommitChecks;
use tributary_lib::ci_log::{self, LogLineKind};
use tributary_lib::requests::Check;

use super::*;

/// How long the runner may take for a commit's jobs.
pub(super) const PATIENCE: Duration = Duration::from_secs(90);

/// A build, then tests on two systems, one of which breaks twice before it passes, and a
/// job that waits for both.
const CHECKS: &str = r#"name: Checks
on: push
jobs:
  build:
    runs-on: tests
    steps:
      - run: echo Building
  test:
    needs: build
    runs-on: tests
    strategy:
      fail-fast: false
      matrix:
        os: [linux, mac]
    steps:
      - name: Get ready
        run: echo Ready for ${{ matrix.os }}
      - name: Unit tests
        run: |
          echo Testing on ${{ matrix.os }}, attempt ${{ github.run_attempt }}
          if [ ${{ matrix.os }} = mac ] && [ ${{ github.run_attempt }} -lt 3 ]; then
            echo "::error file=lantern.rs,line=3::The lantern went out"
            exit 3
          fi
      - name: Tidy up
        run: echo Tidying
  publish:
    needs: test
    runs-on: tests
    steps:
      - run: echo Publishing
"#;

/// A job that's still running when it's cancelled.
const SLOW: &str = r#"name: Slow
on: push
jobs:
  wait:
    runs-on: tests
    steps:
      - name: Wait for the tide
        run: sleep 60
"#;

/// Push `workflow` to a branch of its own, in the server's `folder` (".forgejo" or ".gitea"),
/// and give the commit.
pub(super) fn push(
    server: &Server,
    repo: &mut TempRepo,
    branch: &str,
    folder: &str,
    workflow: &str,
) -> String {
    repo.git(&["switch", "--quiet", "--create", branch, "origin/main"]);
    let folder = repo.path().join(folder).join("workflows");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("checks.yml"), workflow).unwrap();
    repo.git(&["add", "."]);
    repo.git(&["commit", "--quiet", "-m", "Add the checks"]);
    let header = format!("http.extraHeader=Authorization: token {}", server.maya);
    repo.git(&["-c", &header, "push", "--quiet", "origin", branch]);
    repo.git(&["rev-parse", "HEAD"]).trim().to_owned()
}

/// The commit's checks, asked for until `ready` says so.
pub(super) fn checks_once(
    repo: &TempRepo,
    commit: &str,
    ready: impl Fn(&CommitChecks) -> bool,
) -> CommitChecks {
    let started = Instant::now();
    loop {
        let found = wait(ci::commit_checks(repo.path(), commit.to_owned())).unwrap();
        if ready(&found) {
            return found;
        }
        assert!(started.elapsed() < PATIENCE, "{:?}", found.checks);
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// `count` checks, all finished.
pub(super) fn finished(count: usize) -> impl Fn(&CommitChecks) -> bool {
    move |found| {
        found.checks.len() == count
            && !found
                .checks
                .iter()
                .any(|check| check.state == Some(CheckState::Pending))
    }
}

pub(super) fn named<'a>(found: &'a CommitChecks, name: &str) -> &'a Check {
    found
        .checks
        .iter()
        .find(|check| check.name == name)
        .unwrap_or_else(|| panic!("no {name} in {:?}", found.checks))
}

#[test]
#[ignore = "needs a Forgejo server"]
fn server_runs_failed_and_cancelled_jobs_again() {
    let server = Server::from_env();
    common::sign_ins_kept_apart();
    let host = server.host.as_str();
    let name = format!("beacon-{}", std::process::id());
    server.api(
        &server.maya,
        Method::POST,
        "/user/repos",
        json!({ "name": name, "auto_init": true, "default_branch": "main" }),
    );
    let mut repo = TempRepo::empty("forgejo-actions");
    let address = format!("https://{host}/maya/{name}.git");
    repo.git(&["clone", "--quiet", &address, "."]);
    let commit = push(&server, &mut repo, "ci/checks", ".forgejo", CHECKS);

    // Signed out, a public repository says why a job failed, and can't run it again.
    let found = checks_once(&repo, &commit, finished(4));
    assert!(!found.can_rerun);
    let broken = named(&found, "test (mac)");
    assert_eq!(broken.state, Some(CheckState::Failure));
    assert_eq!(named(&found, "publish").state, None);
    let page = broken.url.clone().unwrap();
    let log = wait(ci_log::check_log(repo.path(), page.clone())).unwrap();
    assert!(!log.can_rerun);
    let steps: Vec<_> = log
        .steps
        .iter()
        .map(|step| (step.name.as_str(), step.state))
        .collect();
    assert_eq!(
        steps,
        [
            ("Set up job", Some(CheckState::Success)),
            ("Get ready", Some(CheckState::Success)),
            ("Unit tests", Some(CheckState::Failure)),
            ("Tidy up", None),
            ("Complete job", Some(CheckState::Failure)),
        ]
    );
    assert_eq!(log.step.as_deref(), Some("Unit tests"));
    assert_eq!((log.missing.as_deref(), log.cut), (None, false));
    // Only that step's lines, with its error said as one.
    assert_eq!(log.lines[0].text, "Testing on mac, attempt 1");
    assert!(
        log.lines
            .iter()
            .any(|line| line.text == "The lantern went out" && line.kind == LogLineKind::Error),
        "{:?}",
        log.lines
    );
    assert!(!log.lines.iter().any(|line| line.text.contains("Ready for")));
    let refused = wait(ci_log::rerun_job(repo.path(), page.clone())).unwrap_err();
    assert!(refused.to_string().contains("Sign in"), "{refused}");

    // Signed in, the one job runs again, and breaks again.
    wait(account::sign_in(host, &server.maya)).unwrap();
    assert!(
        wait(ci::commit_checks(repo.path(), commit.clone()))
            .unwrap()
            .can_rerun
    );
    assert!(
        wait(ci_log::check_log(repo.path(), page.clone()))
            .unwrap()
            .can_rerun
    );
    assert_eq!(
        wait(ci_log::rerun_job(repo.path(), page.clone())).unwrap(),
        "Running the job again"
    );
    checks_once(&repo, &commit, finished(4));
    let log = wait(ci_log::check_log(repo.path(), page)).unwrap();
    assert_eq!(log.lines[0].text, "Testing on mac, attempt 2");

    // All the failed ones, and the job that waited for them runs too. The rest don't.
    assert_eq!(
        wait(ci::rerun_failed(repo.path(), commit.clone())).unwrap(),
        "Running the failed jobs again"
    );
    let found = checks_once(&repo, &commit, |found| {
        finished(4)(found) && named(found, "publish").state.is_some()
    });
    assert!(
        found
            .checks
            .iter()
            .all(|check| check.state == Some(CheckState::Success)),
        "{:?}",
        found.checks
    );
    assert!(!found.can_rerun);
    assert_eq!(
        wait(ci::rerun_failed(repo.path(), commit)).unwrap(),
        "There was nothing to run again"
    );

    // A job cancelled while it ran.
    let commit = push(&server, &mut repo, "ci/slow", ".forgejo", SLOW);
    checks_once(&repo, &commit, |found| {
        let page = found.checks.first().and_then(|check| check.url.clone());
        page.is_some_and(|page| {
            // Once the runner has said it started.
            let log = wait(ci_log::check_log(repo.path(), page)).unwrap();
            !log.lines.is_empty()
        })
    });
    let actions = format!("/repos/maya/{name}/actions/runs");
    let cancel = || {
        let runs = server.api(
            &server.maya,
            Method::GET,
            &format!("{actions}?head_sha={commit}"),
            Value::Null,
        );
        let id = runs["workflow_runs"][0]["id"].as_u64().unwrap();
        server.api(
            &server.maya,
            Method::POST,
            &format!("{actions}/{id}/cancel"),
            Value::Null,
        );
    };
    cancel();
    let found = checks_once(&repo, &commit, finished(1));
    assert_eq!(found.checks[0].state, Some(CheckState::Cancelled));
    assert!(found.can_rerun);
    let log = wait(ci_log::check_log(
        repo.path(),
        found.checks[0].url.clone().unwrap(),
    ))
    .unwrap();
    assert_eq!(log.step.as_deref(), Some("Wait for the tide"), "{log:?}");
    assert_eq!(
        wait(ci::rerun_failed(repo.path(), commit.clone())).unwrap(),
        "Running the cancelled jobs again"
    );
    checks_once(&repo, &commit, |found| {
        found.checks[0].state == Some(CheckState::Pending)
    });
    cancel();
}
