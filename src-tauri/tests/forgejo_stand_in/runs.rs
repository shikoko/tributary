//! A commit's runs on servers of every age: Forgejo 16 lists a run's jobs, without their
//! steps; 15 lists the runs alone; older ones, and Gitea, have only the commit's statuses.

use tributary_lib::ci::{CommitRuns, Run};

use super::*;

const NOTEBOOK: &str = "/api/v1/repos/maya/notebook";

/// The run's workflow, which publishes after its tests.
const CHECKS: &str = "name: Checks
on: push
jobs:
  build:
    runs-on: docker
  test:
    needs: build
    strategy:
      matrix:
        os: [linux, mac]
  publish:
    needs: [test]
";

/// A commit with two runs of its checks, 6 and then 7, and another service's check. Run 7
/// has built, tests on one system, has a test waiting for a machine, and hasn't published.
/// Its workflow is where GitHub has it, as a repository moved from there may keep it.
fn going(asked: &Asked, version: &str) -> Reply {
    if asked.path == "/api/v1/version" {
        return reply(200, json!({ "version": version }));
    }
    let Some(path) = asked.path.strip_prefix(NOTEBOOK) else {
        return not_found();
    };
    let age: u32 = version.split('.').next().unwrap().parse().unwrap();
    let gitea = !version.contains("+gitea-");
    let status = |place: u32, job: &str, status: &str, description: &str, created: u32| {
        json!({
            "context": format!("Checks / {job} (push)"), "status": status, "description": description,
            "target_url": format!("/maya/notebook/actions/runs/7/jobs/{place}"),
            "created_at": format!("2026-12-20T10:00:{created}Z"), "updated_at": format!("2026-12-20T10:00:{created}Z"),
        })
    };
    let run = |number: u64, status: &str| {
        json!({
            "id": number * 10, "index_in_repo": number, "workflow_id": "checks.yml", "trigger_event": "push",
            "prettyref": "main", "commit_sha": "abc", "status": status, "started": "2026-12-20T10:00:00Z",
            "stopped": null,
        })
    };
    match path {
        _ if path.starts_with("/commits/") => reply(
            200,
            json!({ "statuses": [
                status(0, "build", "success", "Successful in 9s", 10),
                status(1, "test (linux)", "pending", "Has started running", 12),
                status(2, "test (mac)", "pending", "Waiting to run", 11),
                status(3, "publish", "pending", "Blocked by required conditions", 10),
                { "context": "ci/woodpecker/push/lint", "status": "success", "target_url": "https://ci.example.org/7" },
            ] }),
        ),
        "/actions/runs" if gitea => panic!("Gitea's runs are another API"),
        "/actions/runs" if age >= 12 => {
            assert!(asked.query.starts_with("head_sha="), "{}", asked.query);
            reply(
                200,
                json!({ "workflow_runs": [run(7, "running"), run(6, "cancelled")] }),
            )
        }
        "/actions/runs/70/jobs" if age >= 16 => reply(
            200,
            json!([
                { "id": 1, "name": "build", "status": "success" },
                { "id": 2, "name": "test (linux)", "status": "running" },
                { "id": 3, "name": "test (mac)", "status": "waiting" },
                { "id": 4, "name": "publish", "status": "blocked" },
            ]),
        ),
        "/raw/.github/workflows/checks.yml" => {
            assert_eq!(asked.query, "ref=abc");
            Reply {
                status: 200,
                headers: Vec::new(),
                body: CHECKS.to_owned(),
            }
        }
        _ => not_found(),
    }
}

fn runs(server: &Server) -> CommitRuns {
    wait(ci::commit_runs(server.repo.path(), server.commit.clone())).unwrap()
}

/// Each group's name, the groups it waits for, and its jobs: their names, and whether they
/// started and finished.
type Drawn<'a> = (&'a str, Vec<&'a str>, Vec<(&'a str, bool, bool)>);

fn drawn(run: &Run) -> Vec<Drawn<'_>> {
    run.groups
        .iter()
        .map(|group| {
            let jobs = group.jobs.iter().map(|job| {
                assert_eq!((job.steps, job.step.as_ref()), (0, None));
                let times = (job.started_at.is_some(), job.finished_at.is_some());
                (job.name.as_str(), times.0, times.1)
            });
            (
                group.name.as_str(),
                group.needs.iter().map(String::as_str).collect(),
                jobs.collect(),
            )
        })
        .collect()
}

const BUILD: (&str, bool, bool) = ("build", true, true);
const LINUX: (&str, bool, bool) = ("test (linux)", true, false);
const MAC: (&str, bool, bool) = ("test (mac)", false, false);

#[test]
fn draws_the_latest_run_from_forgejo_12_on() {
    for (name, version) in [
        ("runs-16", "16.0.1+gitea-1.22.0"),
        ("runs-15", "15.0.3+gitea-1.22.0"),
        ("runs-12", "12.0.0+gitea-1.22.0"),
    ] {
        let server = Server::of(name, move |asked| going(asked, version));
        let found = runs(&server);
        assert_eq!(found.runs.len(), 1, "{name}: {:?}", found.runs);
        let run = &found.runs[0];
        assert_eq!(
            (run.name.as_str(), run.trigger.as_deref(), run.state),
            ("Checks", Some("on push to main"), Some(CheckState::Pending))
        );
        // Publishing waits for the tests, so it has no job yet.
        assert_eq!(
            drawn(run),
            [
                ("build", vec![], vec![BUILD]),
                ("test", vec!["build"], vec![LINUX, MAC]),
                ("publish", vec!["test"], vec![]),
            ],
            "{name}"
        );
        let page = format!("{}/maya/notebook/actions/runs/7", server.site.root);
        assert_eq!(run.url, Some(page.clone()));
        assert_eq!(
            run.groups[1].jobs[1].url,
            Some(format!("{page}/jobs/2")),
            "{name}"
        );
        let others: Vec<_> = found
            .others
            .iter()
            .map(|check| check.name.as_str())
            .collect();
        assert_eq!(others, ["ci/woodpecker/push/lint"]);

        // A workflow file at a commit is read once, wherever it was found.
        let files = |server: &Server| {
            let asked = server.site.asked();
            asked
                .iter()
                .filter(|asked| asked.path.contains("/raw/"))
                .count()
        };
        assert_eq!(files(&server), 3);
        runs(&server);
        assert_eq!(files(&server), 0, "{name}");
    }
}

#[test]
fn draws_a_run_from_its_jobs_statuses_on_older_servers_and_gitea() {
    for (name, version) in [("runs-11", "11.0.1+gitea-1.22.0"), ("runs-gitea", "1.26.1")] {
        let server = Server::of(name, move |asked| going(asked, version));
        let found = runs(&server);
        assert_eq!((found.runs.len(), found.others.len()), (1, 1), "{name}");
        let run = &found.runs[0];
        assert_eq!(
            (run.name.as_str(), run.trigger.as_deref(), run.state),
            ("Checks", Some("on push"), Some(CheckState::Pending))
        );
        assert_eq!(run.started_at.as_deref(), Some("2026-12-20T10:00:01Z"));
        assert_eq!(run.finished_at, None);
        // What waits for what isn't known, so a job that does is one that hasn't started.
        assert_eq!(
            drawn(run),
            [
                ("build", vec![], vec![BUILD]),
                ("test", vec![], vec![LINUX, MAC]),
                ("publish", vec![], vec![("publish", false, false)]),
            ],
            "{name}"
        );
    }
}

/// A run on Forgejo 17 whose only job finished after the commit's statuses were read: its
/// status still says it's running.
fn just_finished(asked: &Asked) -> Reply {
    let path = asked.path.strip_prefix(NOTEBOOK).unwrap_or(&asked.path);
    match path {
        "/api/v1/version" => reply(200, json!({ "version": "17.0.2+gitea-1.22.0" })),
        _ if path.starts_with("/commits/") => reply(
            200,
            json!({ "statuses": [{
                "context": "Checks / build (push)", "status": "pending", "description": "Has started running",
                "target_url": "/maya/notebook/actions/runs/7/jobs/0",
                "created_at": "2026-12-20T10:00:12Z", "updated_at": "2026-12-20T10:00:12Z",
            }] }),
        ),
        "/actions/runs" => reply(
            200,
            json!({ "workflow_runs": [{
                "id": 70, "index_in_repo": 7, "workflow_id": "checks.yml", "trigger_event": "push",
                "prettyref": "main", "commit_sha": "def", "status": "success",
                "started": "2026-12-20T10:00:12Z", "stopped": "2026-12-20T10:00:20Z",
            }] }),
        ),
        "/actions/runs/70/jobs" => reply(
            200,
            json!([{ "id": 1, "name": "build", "status": "success" }]),
        ),
        "/actions/jobs/1" => reply(
            200,
            json!({ "id": 1, "name": "build", "status": "success", "steps": [
                { "number": 0, "name": "Set up job", "status": "success", "started": "2026-12-20T10:00:13Z", "stopped": "2026-12-20T10:00:14Z" },
                { "number": 1, "name": "Complete job", "status": "success", "started": "2026-12-20T10:00:14Z", "stopped": "2026-12-20T10:00:20Z" },
            ] }),
        ),
        _ => not_found(),
    }
}

#[test]
fn says_how_long_a_job_took_whose_status_is_behind() {
    let server = Server::of("runs-behind", just_finished);
    let found = runs(&server);
    let job = &found.runs[0].groups[0].jobs[0];
    assert_eq!(
        (
            job.state,
            job.started_at.as_deref(),
            job.finished_at.as_deref()
        ),
        (
            Some(CheckState::Success),
            Some("2026-12-20T10:00:13Z"),
            Some("2026-12-20T10:00:20Z")
        )
    );
}
