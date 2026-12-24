//! Forgejo's Actions on servers of every age, drafts on one that marks them its own way, and
//! answering comments on lines on Gitea, against stand-ins for them on this computer
//! (`stand_in`): what's asked of each, and what's said when an old one, or Gitea, can't.
//! What a real server does is in `forgejo.rs`.

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;
#[path = "forgejo_stand_in/lines.rs"]
mod lines;
#[path = "forgejo_stand_in/runs.rs"]
mod runs;
mod stand_in;

use std::io::Write;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};

use common::TempRepo;
use serde_json::{Value, json};
use stand_in::{Asked, Reply, StandIn, json as reply, wait};
use tributary_lib::ci;
use tributary_lib::ci_log::{self, LogLineKind};
use tributary_lib::github::{CheckState, Forge};
use tributary_lib::requests::{RequestChange, change_request};

/// A run's jobs, in order: each one's id, name and status.
type Jobs = Arc<Mutex<Vec<(u64, &'static str, &'static str)>>>;

/// The run every test's commit has: number 7 in the repository, 70 to the API. Its build
/// failed, so publishing never started; another service's check failed too.
fn jobs() -> Jobs {
    Arc::new(Mutex::new(vec![
        (700, "build", "failure"),
        (701, "lint", "cancelled"),
        (702, "docs", "success"),
        (703, "publish", "failure"),
    ]))
}

/// maya's sign-in, as it's sent: "maya:forgejo-token", in base64.
const SIGN_IN: &str = "Basic bWF5YTpmb3JnZWpvLXRva2Vu";

/// A job this account may not run again.
const DEPLOY: u64 = 709;

/// A server that runs `version`, with a repository `maya/notebook` on it.
struct Server {
    site: StandIn,
    repo: TempRepo,
    commit: String,
}

impl Server {
    fn start(name: &str, version: &'static str, jobs: &Jobs) -> Self {
        let jobs = jobs.clone();
        Self::of(name, move |asked| answer(asked, version, &jobs))
    }

    /// One that answers with what `answer` gives back.
    fn of(name: &str, answer: impl Fn(&Asked) -> Reply + Send + 'static) -> Self {
        common::sign_ins_kept_apart();
        let site = StandIn::start(answer);
        let mut repo = TempRepo::new(name);
        let commit = repo.commit("README.md", "First");
        let remote = format!("{}/maya/notebook.git", site.root);
        repo.git(&["remote", "add", "origin", &remote]);
        Server { site, repo, commit }
    }

    /// Keep a sign-in for it, as signing in does.
    fn sign_in(&self) {
        let host = self.site.root.trim_start_matches("http://");
        let mut git = Command::new("git")
            .args(["credential", "approve"])
            .stdin(Stdio::piped())
            .spawn()
            .unwrap();
        let credential =
            format!("protocol=https\nhost={host}\nusername=maya\npassword=forgejo-token\n\n");
        git.stdin
            .take()
            .unwrap()
            .write_all(credential.as_bytes())
            .unwrap();
        assert!(git.wait().unwrap().success());
    }

    /// The page of the run's job at `place`.
    fn job(&self, place: usize) -> String {
        format!(
            "{}/maya/notebook/actions/runs/7/jobs/{place}",
            self.site.root
        )
    }

    fn checks(&self) -> ci::CommitChecks {
        wait(ci::commit_checks(self.repo.path(), self.commit.clone())).unwrap()
    }

    fn log(&self, url: &str) -> ci_log::CheckLog {
        wait(ci_log::check_log(self.repo.path(), url.to_owned())).unwrap()
    }

    /// What it was asked to change since the last time, like "/jobs/700/rerun".
    fn changed(&self) -> Vec<String> {
        self.site
            .asked()
            .iter()
            .filter(|asked| asked.method != "GET")
            .map(|asked| {
                assert_eq!(asked.header("authorization"), Some(SIGN_IN));
                asked
                    .path
                    .replace("/api/v1/repos/maya/notebook/actions", "")
            })
            .collect()
    }
}

/// What a server that runs `version` says.
fn answer(asked: &Asked, version: &str, jobs: &Jobs) -> Reply {
    if asked.path == "/api/v1/version" {
        return reply(200, json!({ "version": version }));
    }
    let Some(path) = asked.path.strip_prefix("/api/v1/repos/maya/notebook") else {
        return not_found();
    };
    if path.starts_with("/commits/") {
        return reply(200, statuses(&jobs.lock().unwrap()));
    }
    // Gitea has the same addresses, with other answers.
    let gitea = !version.contains("+gitea-");
    let age = version.split('.').next().unwrap().parse().unwrap_or(0);
    match path {
        "/actions/runs" if gitea => reply(
            200,
            json!({ "total_count": 1, "workflow_runs": [{ "id": 70, "run_number": 7 }] }),
        ),
        "/actions/runs" => {
            assert_eq!(asked.query, "run_number=7&limit=1");
            reply(
                200,
                json!({ "total_count": 1, "workflow_runs": [{ "id": 70, "index_in_repo": 7 }] }),
            )
        }
        "/actions/runs/70/jobs" if age >= 16 => {
            let jobs = jobs.lock().unwrap();
            let jobs = jobs
                .iter()
                .map(|(id, name, status)| json!({ "id": id, "name": name, "status": status }));
            reply(200, jobs.collect())
        }
        "/actions/jobs/700" if age >= 17 => reply(
            200,
            json!({ "id": 700, "name": "build", "status": "failure", "steps": [
            { "number": 0, "name": "Set up job", "status": "success", "started": "2026-12-20T10:00:00Z", "stopped": "2026-12-20T10:00:02Z" },
            { "number": 1, "name": "Compile", "status": "failure", "started": "2026-12-20T10:00:02Z", "stopped": "2026-12-20T10:00:09Z" },
            { "number": 2, "name": "Complete job", "status": "success", "started": "2026-12-20T10:00:09Z", "stopped": "2026-12-20T10:00:09Z" },
        ] }),
        ),
        "/actions/jobs/703" if age >= 17 => reply(
            200,
            json!({ "id": 703, "name": "publish", "status": "failure" }),
        ),
        "/actions/jobs/700/logs" if age >= 16 => {
            // Forgejo 16 doesn't know of steps, and gives the whole log.
            let step = "2026-12-20T10:00:02.5Z cc lantern.c\n2026-12-20T10:00:08.1Z ::error file=lantern.c,line=3::no wick\n";
            let body = if age >= 17 && asked.query == "step=1" {
                step.to_owned()
            } else {
                format!("2026-12-20T10:00:00.1Z Getting ready\n{step}")
            };
            Reply {
                status: 200,
                headers: Vec::new(),
                body,
            }
        }
        "/actions/jobs/703/logs" if age >= 16 => {
            reply(404, json!({ "message": "job has not been executed yet" }))
        }
        _ if path.ends_with("/rerun") && age >= 17 && asked.method == "POST" => {
            rerun(path, &mut jobs.lock().unwrap())
        }
        _ => not_found(),
    }
}

fn not_found() -> Reply {
    reply(404, json!({ "message": "The target couldn't be found." }))
}

/// The commit's statuses: its run's jobs, and one of another service's.
fn statuses(jobs: &[(u64, &str, &str)]) -> Value {
    let mut statuses: Vec<Value> = jobs
        .iter()
        .enumerate()
        .map(|(place, (_, name, status))| {
            // A cancelled job's status is a failure that says so.
            let (status, description) = match *status {
                "cancelled" => ("failure", "Has been cancelled"),
                "failure" => ("failure", "Failing after 9s"),
                other => (other, ""),
            };
            json!({
                "context": format!("Checks / {name} (push)"),
                "status": status,
                "description": description,
                "target_url": format!("/maya/notebook/actions/runs/7/jobs/{place}"),
            })
        })
        .collect();
    statuses.push(json!({
        "context": "ci/woodpecker/push/test",
        "status": "failure",
        "target_url": "https://ci.example.org/repos/1/pipeline/7",
    }));
    json!({ "state": "failure", "statuses": statuses })
}

/// Run a job again: build takes publishing, which waits for it, along. Deploying takes more
/// than this account may do.
fn rerun(path: &str, jobs: &mut [(u64, &'static str, &'static str)]) -> Reply {
    let id: u64 = path.split('/').nth(3).unwrap().parse().unwrap();
    if id == DEPLOY {
        return reply(
            403,
            json!({ "message": "user should have a permission to write to a repo" }),
        );
    }
    for (each, name, status) in jobs.iter_mut() {
        if *each == id {
            *status = "waiting";
        } else if id == 700 && *name == "publish" {
            *status = "blocked";
        }
    }
    reply(204, Value::Null)
}

#[test]
fn runs_each_failed_job_again_once_on_forgejo_17() {
    let jobs = jobs();
    let server = Server::start("forgejo-17", "17.0.2+gitea-1.22.0", &jobs);

    // Signed out, everything can be read, and nothing run.
    let checks = server.checks();
    assert_eq!((checks.forge, checks.checks.len()), (Forge::Forgejo, 5));
    assert!(!checks.can_rerun);
    let log = server.log(&server.job(0));
    assert!(!log.can_rerun && !log.signed_in);
    let refused = wait(ci_log::rerun_job(server.repo.path(), server.job(0))).unwrap_err();
    assert!(refused.to_string().contains("ign in"), "{refused}");
    assert_eq!(server.changed(), [""; 0]);

    server.sign_in();
    assert!(server.checks().can_rerun);

    // Where it failed: only that step's lines, without their times.
    let log = server.log(&server.job(0));
    assert_eq!(log.step.as_deref(), Some("Compile"));
    let steps: Vec<_> = log.steps.iter().map(|step| step.state).collect();
    let (passed, failed) = (Some(CheckState::Success), Some(CheckState::Failure));
    assert_eq!(steps, [passed, failed, passed]);
    let lines: Vec<_> = log
        .lines
        .iter()
        .map(|line| (line.kind, line.text.as_str()))
        .collect();
    assert_eq!(
        lines,
        [
            (LogLineKind::Plain, "cc lantern.c"),
            (LogLineKind::Error, "no wick")
        ]
    );
    assert!(log.can_rerun && log.missing.is_none());

    // A job that never started has no log, and can still be run.
    let log = server.log(&server.job(3));
    assert_eq!(
        log.missing.as_deref(),
        Some("It never started, so it has no log.")
    );
    assert!(log.can_rerun && log.steps.is_empty() && log.lines.is_empty());

    // Another service's check opens there.
    let log = server.log("https://ci.example.org/repos/1/pipeline/7");
    assert!(!log.can_rerun && log.missing.is_some());

    // All at once: publishing runs with the build it waits for, so it isn't asked for.
    assert_eq!(server.changed(), [""; 0]);
    let said = wait(ci::rerun_failed(server.repo.path(), server.commit.clone())).unwrap();
    assert_eq!(said, "Running the failed and cancelled jobs again");
    assert_eq!(server.changed(), ["/jobs/700/rerun", "/jobs/701/rerun"]);
    // Only the other service's check is left failed, which isn't Forgejo's to run.
    assert!(!server.checks().can_rerun);
}

#[test]
fn says_why_a_server_wont_run_a_job_again() {
    let jobs: Jobs = Arc::new(Mutex::new(vec![(DEPLOY, "deploy", "failure")]));
    let server = Server::start("forgejo-refuses", "17.0.2+gitea-1.22.0", &jobs);
    server.sign_in();
    let one = wait(ci_log::rerun_job(server.repo.path(), server.job(0))).unwrap_err();
    let all = wait(ci::rerun_failed(server.repo.path(), server.commit.clone())).unwrap_err();
    for refused in [one, all] {
        assert!(
            refused
                .to_string()
                .contains("user should have a permission to write to a repo"),
            "{refused}"
        );
    }
    // A job that isn't there any more (its run was deleted).
    let gone = wait(ci_log::rerun_job(server.repo.path(), server.job(4))).unwrap_err();
    assert!(gone.to_string().contains("didn't find that job"), "{gone}");
}

#[test]
fn reads_the_whole_log_on_forgejo_16_and_runs_nothing() {
    let server = Server::start("forgejo-16", "16.0.1+gitea-1.22.0", &jobs());
    server.sign_in();
    assert!(!server.checks().can_rerun);
    let log = server.log(&server.job(0));
    let lines: Vec<_> = log.lines.iter().map(|line| line.text.as_str()).collect();
    assert_eq!(lines, ["Getting ready", "cc lantern.c", "no wick"]);
    assert!(log.steps.is_empty() && log.step.is_none());
    assert!(!log.can_rerun && log.signed_in);
    runs_nothing(&server);
}

#[test]
fn points_to_the_site_on_older_servers_and_gitea() {
    // Gitea 1.26 is newer than Forgejo 17's API, and answers the same addresses differently.
    for (name, version) in [
        ("forgejo-15", "15.0.3+gitea-1.22.0"),
        ("gitea", "1.26.1"),
        ("gitea-29", "29.0.0+dev-661-g1a2b3c4"),
    ] {
        let server = Server::start(name, version, &jobs());
        server.sign_in();
        let checks = server.checks();
        assert_eq!((checks.checks.len(), checks.can_rerun), (5, false));
        let log = server.log(&server.job(0));
        let host = server.site.root.trim_start_matches("http://");
        assert_eq!(
            log.missing,
            Some(format!("Its log is on {host}: open it there."))
        );
        assert!(log.lines.is_empty() && !log.can_rerun && log.signed_in);
        runs_nothing(&server);
    }
}

/// Asked to run a job again, it says the site has to, and asks the server for nothing.
fn runs_nothing(server: &Server) {
    let one = wait(ci_log::rerun_job(server.repo.path(), server.job(0))).unwrap_err();
    let all = wait(ci::rerun_failed(server.repo.path(), server.commit.clone())).unwrap_err();
    for (said, run) in [(one, "run it there."), (all, "run them there.")] {
        assert!(said.to_string().ends_with(run), "{said}");
    }
    assert_eq!(server.changed(), [""; 0]);
}

/// A pull request titled `title` on a server whose settings say drafts start with
/// "Entwurf:". It keeps the title it's given.
fn german(asked: &Asked, title: &Mutex<String>) -> Reply {
    let mut title = title.lock().unwrap();
    match (asked.method.as_str(), asked.path.as_str()) {
        (_, "/api/v1/version") => {
            return reply(200, json!({ "version": "17.0.2+gitea-1.22.0" }));
        }
        ("GET", "/api/v1/repos/maya/notebook/pulls/3") => {}
        ("PATCH", "/api/v1/repos/maya/notebook/pulls/3") => {
            *title = asked.body["title"].as_str().unwrap().to_owned();
        }
        _ => return not_found(),
    }
    reply(
        200,
        json!({
            "number": 3, "title": *title, "html_url": "", "state": "open",
            "draft": title.starts_with("Entwurf:"), "created_at": "2026-12-20T10:00:00Z",
            "head": { "ref": "tags" }, "base": { "ref": "main" },
        }),
    )
}

#[test]
fn says_when_a_server_marks_drafts_its_own_way() {
    let title = Arc::new(Mutex::new("Entwurf: Add tags".to_owned()));
    let kept = title.clone();
    let server = Server::of("forgejo-german", move |asked| german(asked, &kept));
    server.sign_in();
    for (draft, titled) in [(false, "Entwurf: Add tags"), (true, "Add tags")] {
        titled.clone_into(&mut title.lock().unwrap());
        let change = RequestChange::Draft { draft };
        let said = wait(change_request(server.repo.path(), 3, change)).unwrap_err();
        assert!(
            said.to_string()
                .ends_with("marks drafts in its own way: change #3's title there."),
            "{said}"
        );
        // And its title is as it was, without a "WIP:" that means nothing there.
        assert_eq!(*title.lock().unwrap(), titled);
    }
}
