//! Gitea's Actions on servers of every age, answering as real ones of these versions do: 28
//! and 1.26 have a job's steps and run it again; 1.25 lists a run's jobs, without their
//! steps; 1.24 has only a page for each.

use super::*;

const NOTEBOOK: &str = "/api/v1/repos/maya/notebook";

/// A job as Gitea lists it: its id, its name, how it ended (none: it hasn't) and its steps,
/// each with how it ended.
struct Job {
    id: u64,
    name: &'static str,
    ended: Option<&'static str>,
    steps: &'static [(&'static str, &'static str)],
}

const fn job(
    id: u64,
    name: &'static str,
    ended: Option<&'static str>,
    steps: &'static [(&'static str, &'static str)],
) -> Job {
    Job {
        id,
        name,
        ended,
        steps,
    }
}

/// The jobs of run 7, whose id is 70.
const JOBS: [Job; 5] = [
    job(
        700,
        "build",
        Some("failure"),
        &[
            ("Get ready", "success"),
            ("Compile", "failure"),
            ("Tidy up", "skipped"),
        ],
    ),
    job(701, "lint", Some("cancelled"), &[("Look", "cancelled")]),
    job(702, "docs", Some("success"), &[("Write", "success")]),
    job(703, "publish", Some("failure"), &[]),
    job(704, "old", Some("failure"), &[("Dig", "failure")]),
];

/// The build's log: getting ready takes until 10:00:02, and compiling until 10:00:09.
const LOG: &str = "2026-12-20T10:00:00.1Z Getting ready
2026-12-20T10:00:03.5Z ::group::Run make
2026-12-20T10:00:03.6Z make
2026-12-20T10:00:03.7Z ::endgroup::
2026-12-20T10:00:04.5Z cc lantern.c
2026-12-20T10:00:08.1Z ::error file=lantern.c,line=3::no wick
2026-12-20T10:00:08.2Z   \u{274c}  Failure - Main Compile
2026-12-20T10:00:11.0Z Cleaning up container for job build
";

/// (1, 26) for "1.26.4".
fn age(version: &str) -> (u32, u32) {
    let mut numbers = version.split('.').map(|number| number.parse().unwrap());
    (numbers.next().unwrap(), numbers.next().unwrap())
}

/// Whether a job's page goes by the API's ids, as from 1.26 on.
fn pages_by_id(version: &str) -> bool {
    age(version) >= (1, 26)
}

/// The page of the job at `place` in run 7, on a server of this version.
fn page(version: &str, place: usize) -> String {
    if pages_by_id(version) {
        format!("/maya/notebook/actions/runs/70/jobs/{}", JOBS[place].id)
    } else {
        format!("/maya/notebook/actions/runs/7/jobs/{place}")
    }
}

fn listed(version: &str, place: usize) -> Value {
    let job = &JOBS[place];
    let steps: Vec<Value> = job
        .steps
        .iter()
        .enumerate()
        .map(|(number, (name, ended))| {
            // Compiling is from 10:00:03 to 10:00:09.
            let (from, to) = if number == 0 { (0, 2) } else { (3, 9) };
            json!({
                "name": name, "number": number, "status": "completed", "conclusion": ended,
                "started_at": format!("2026-12-20T10:00:0{from}Z"),
                "completed_at": format!("2026-12-20T10:00:0{to}Z"),
            })
        })
        .collect();
    json!({
        "id": job.id, "run_id": 70, "name": job.name, "run_attempt": 1,
        // By the name in the server's settings, which can be another than the remote's.
        "html_url": format!("https://git.studio.example{}", page(version, place)),
        "status": if job.ended.is_some() { "completed" } else { "in_progress" },
        "conclusion": job.ended,
        "steps": if age(version) >= (1, 26) { json!(steps) } else { Value::Null },
    })
}

fn message(status: u16, message: &str) -> Reply {
    reply(status, json!({ "message": message, "errors": [] }))
}

/// Gitea's answer to an address it doesn't have, which isn't JSON.
fn no_page() -> Reply {
    Reply {
        status: 404,
        headers: Vec::new(),
        body: "404 page not found\n".into(),
    }
}

/// What a Gitea server says. `finished`: whether the run has.
fn gitea(asked: &Asked, version: &str, finished: bool) -> Reply {
    if asked.path == "/api/v1/version" {
        return reply(200, json!({ "version": version }));
    }
    let Some(path) = asked.path.strip_prefix(NOTEBOOK) else {
        return not_found();
    };
    if path.starts_with("/commits/") {
        return reply(200, statuses(version));
    }
    if asked.header("authorization").is_none() {
        return message(401, "token is required");
    }
    let age = age(version);
    let job = |id: &str| JOBS.iter().position(|job| job.id.to_string() == id);
    let parts: Vec<&str> = path.split('/').skip(2).collect();
    match (asked.method.as_str(), parts.as_slice()) {
        ("GET", ["jobs", id, "logs"]) => match (job(id), *id) {
            (_, "703") => message(404, "job not started"),
            (_, "704") => message(404, "logs have been cleaned up"),
            (Some(_), _) => Reply {
                status: 200,
                headers: Vec::new(),
                body: LOG.into(),
            },
            _ => message(404, "not found"),
        },
        _ if age < (1, 25) => no_page(),
        // The first job of the server's first run, whose number is 1 too.
        ("GET", ["jobs", "1"]) => reply(
            200,
            json!({
                "id": 1, "run_id": 1, "name": "first", "conclusion": "failure", "steps": null,
                "html_url": "https://git.studio.example/maya/notebook/actions/runs/1/jobs/0",
            }),
        ),
        ("GET", ["jobs", id]) => match job(id) {
            Some(place) => reply(200, listed(version, place)),
            None => message(404, "not found"),
        },
        ("GET", ["runs"]) => runs(asked),
        ("GET", ["runs", "70", "jobs"]) => {
            let jobs: Vec<Value> = (0..JOBS.len())
                .map(|place| listed(version, place))
                .collect();
            reply(200, json!({ "total_count": jobs.len(), "jobs": jobs }))
        }
        ("POST", _) if age < (1, 26) => no_page(),
        ("POST", _) if !finished => message(400, "this workflow run is not done"),
        ("POST", ["runs", "70", "jobs", "702", "rerun"]) => {
            message(403, "user should have a permission to write to a repo")
        }
        ("POST", ["runs", "70", "jobs", _, "rerun"] | ["runs", "70", "rerun-failed-jobs"]) => {
            reply(201, json!({}))
        }
        _ => message(404, "not found"),
    }
}

/// Its runs, newest first, 20 at a time at most, as its settings say: 1 to 100, whose ids are
/// ten times that, without 11 to 60, which were deleted, all but the seventh being others'.
fn runs(asked: &Asked) -> Reply {
    let page: usize = asked
        .query
        .split('&')
        .find_map(|each| each.strip_prefix("page="))
        .map_or(1, |page| page.parse().unwrap());
    let runs: Vec<Value> = (1..=100u64)
        .rev()
        .filter(|number| !(11..=60).contains(number))
        .skip((page - 1) * 20)
        .take(20)
        .map(|number| json!({ "id": number * 10, "run_number": number, "status": "completed" }))
        .collect();
    reply(200, json!({ "total_count": 50, "workflow_runs": runs }))
}

/// The commit's statuses, in the words of the version, and one of another service's.
fn statuses(version: &str) -> Value {
    let mut statuses: Vec<Value> = JOBS
        .iter()
        .enumerate()
        .map(|(place, job)| {
            let (status, said) = match job.ended {
                Some("cancelled") if age(version) >= (1, 27) => ("failure", "Canceled after 6s"),
                Some("cancelled") => ("failure", "Has been cancelled"),
                Some("failure") => ("failure", "Failing after 9s"),
                Some(other) => (other, ""),
                None => ("pending", "In progress"),
            };
            json!({
                "context": format!("Checks / {} (push)", job.name), "status": status,
                "description": said, "target_url": page(version, place),
            })
        })
        .collect();
    statuses.push(json!({
        "context": "ci/woodpecker/push/test", "status": "failure",
        "target_url": "https://ci.example.org/repos/1/pipeline/7",
    }));
    json!({ "state": "failure", "statuses": statuses })
}

/// A server that runs this version of Gitea, and the page of each of the run's jobs.
fn server(name: &str, version: &'static str, finished: bool) -> (Server, Vec<String>) {
    let server = Server::of(name, move |asked| gitea(asked, version, finished));
    let pages = (0..JOBS.len())
        .map(|place| format!("{}{}", server.site.root, page(version, place)))
        .collect();
    (server, pages)
}

fn lines(log: &ci_log::CheckLog) -> Vec<(LogLineKind, &str)> {
    log.lines
        .iter()
        .map(|line| (line.kind, line.text.as_str()))
        .collect()
}

#[test]
fn says_why_a_job_failed_and_runs_it_again() {
    for (name, version) in [("gitea-1-26", "1.26.4"), ("gitea-28", "28.5.0")] {
        let (server, pages) = server(name, version, true);
        server.sign_in();
        let checks = server.checks();
        assert_eq!((checks.checks.len(), checks.can_rerun), (6, true));
        let lint = checks.checks.iter().find(|check| check.name == "lint");
        assert_eq!(
            lint.unwrap().state,
            Some(CheckState::Cancelled),
            "{version}"
        );

        // Where it failed: only the lines written during that step.
        let log = server.log(&pages[0]);
        assert_eq!(log.step.as_deref(), Some("Compile"));
        let steps: Vec<_> = log.steps.iter().map(|step| step.state).collect();
        let (passed, failed) = (Some(CheckState::Success), Some(CheckState::Failure));
        assert_eq!(steps, [passed, failed, None]);
        assert_eq!(
            lines(&log),
            [
                (LogLineKind::Command, "Run make"),
                (LogLineKind::Plain, "make"),
                (LogLineKind::Plain, "cc lantern.c"),
                (LogLineKind::Error, "no wick"),
                (LogLineKind::Error, "  \u{274c}  Failure - Main Compile"),
            ]
        );
        assert!(log.can_rerun && log.signed_in && log.missing.is_none());
        // Where one was cancelled.
        assert_eq!(server.log(&pages[1]).step.as_deref(), Some("Look"));

        assert_eq!(server.changed(), [""; 0]);
        let said = wait(ci_log::rerun_job(server.repo.path(), pages[0].clone())).unwrap();
        assert_eq!(said, "Running the job again");
        assert_eq!(server.changed(), ["/runs/70/jobs/700/rerun"]);
        // All at once, which is one thing to ask of a run.
        let said = wait(ci::rerun_failed(server.repo.path(), server.commit.clone())).unwrap();
        assert_eq!(said, "Running the failed and cancelled jobs again");
        assert_eq!(server.changed(), ["/runs/70/rerun-failed-jobs"]);
    }
}

#[test]
fn says_what_there_is_when_a_gitea_job_has_no_log() {
    let (server, pages) = server("gitea-no-log", "28.5.0", true);
    // Signed out, Gitea says nothing of its jobs.
    let host = server.site.root.trim_start_matches("http://").to_owned();
    let log = server.log(&pages[0]);
    assert_eq!(
        log.missing,
        Some(format!(
            "Sign in to {host} (Settings, Accounts) to see its log."
        ))
    );
    assert!(!log.can_rerun && !log.signed_in && log.lines.is_empty());
    assert!(!server.checks().can_rerun);

    server.sign_in();
    let log = server.log(&pages[3]);
    assert_eq!(
        log.missing.as_deref(),
        Some("It never started, so it has no log.")
    );
    assert!(log.can_rerun && log.steps.is_empty());
    let log = server.log(&pages[4]);
    assert_eq!(
        log.missing,
        Some(format!(
            "{host} didn't give its log: it may be too old to keep."
        ))
    );
    assert_eq!(log.step.as_deref(), Some("Dig"));
    // Another service's check opens there.
    let log = server.log("https://ci.example.org/repos/1/pipeline/7");
    assert!(!log.can_rerun);
    assert!(log.missing.unwrap().contains("wasn't run by Gitea Actions"));
}

#[test]
fn says_why_gitea_wont_run_a_job_again() {
    let (going, pages) = server("gitea-going", "28.5.0", false);
    going.sign_in();
    let host = going.site.root.trim_start_matches("http://").to_owned();
    let one = wait(ci_log::rerun_job(going.repo.path(), pages[0].clone())).unwrap_err();
    assert_eq!(
        one.to_string(),
        format!("{host} can't run it again yet: its workflow is still running.")
    );
    let all = wait(ci::rerun_failed(going.repo.path(), going.commit.clone())).unwrap_err();
    assert_eq!(
        all.to_string(),
        format!("{host} can't run them again yet: their workflow is still running.")
    );

    let (server, pages) = server("gitea-refuses", "28.5.0", true);
    server.sign_in();
    let refused = wait(ci_log::rerun_job(server.repo.path(), pages[2].clone())).unwrap_err();
    assert!(
        refused
            .to_string()
            .contains("user should have a permission to write to a repo"),
        "{refused}"
    );
    // A job that isn't there any more (its run was deleted).
    let gone = pages[0].replace("/jobs/700", "/jobs/799");
    let gone = wait(ci_log::rerun_job(server.repo.path(), gone)).unwrap_err();
    assert!(gone.to_string().contains("didn't find that job"), "{gone}");
}

#[test]
fn reads_the_whole_log_on_gitea_1_25_and_runs_nothing() {
    let (server, pages) = server("gitea-1-25", "1.25.5", true);
    server.sign_in();
    assert!(!server.checks().can_rerun);
    server.site.asked();
    // Run 7 is found by its number, on an earlier page than it would be on if none of the
    // runs had been deleted.
    let log = server.log(&pages[0]);
    assert_eq!(log.lines.len(), 7);
    assert_eq!(lines(&log)[0], (LogLineKind::Plain, "Getting ready"));
    assert!(log.steps.is_empty() && log.step.is_none() && log.missing.is_none());
    assert!(!log.can_rerun && log.signed_in);
    let pages_read: Vec<String> = server
        .site
        .asked()
        .into_iter()
        .filter(|asked| asked.path.ends_with("/actions/runs"))
        .map(|asked| asked.query)
        .collect();
    assert_eq!(
        pages_read,
        [
            "limit=50&page=1",
            "limit=50&page=5",
            "limit=50&page=4",
            "limit=50&page=3"
        ]
    );
    runs_nothing(&server, &pages[0]);

    // Its second job isn't the one whose id is 1, of the server's first run.
    let second = format!("{}/maya/notebook/actions/runs/1/jobs/1", server.site.root);
    let log = server.log(&second);
    let host = server.site.root.trim_start_matches("http://");
    assert_eq!(
        log.missing,
        Some(format!("Its log is on {host}: open it there."))
    );
}

#[test]
fn points_to_the_site_on_gitea_1_24() {
    let (server, pages) = server("gitea-1-24", "1.24.7", true);
    server.sign_in();
    let checks = server.checks();
    assert_eq!((checks.checks.len(), checks.can_rerun), (6, false));
    let log = server.log(&pages[0]);
    let host = server.site.root.trim_start_matches("http://");
    assert_eq!(
        log.missing,
        Some(format!("Its log is on {host}: open it there."))
    );
    assert!(log.lines.is_empty() && !log.can_rerun && log.signed_in);
    runs_nothing(&server, &pages[0]);
}
