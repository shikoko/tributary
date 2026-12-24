use serde_json::json;

use super::*;
use crate::ci::Job;

fn read<T: serde::de::DeserializeOwned>(json: serde_json::Value) -> T {
    serde_json::from_value(json).unwrap_or_else(|e| panic!("{e}"))
}

fn repo() -> Repo {
    Repo {
        remote: "origin".into(),
        host: "codeberg.org".into(),
        base: "https://codeberg.org".into(),
        full_name: "maya/notebook".into(),
    }
}

/// A job as Forgejo 17 gives it by itself, 7 seconds in all.
fn raw(status: &str) -> RawJob {
    read(json!({
        "id": 19, "name": "publish", "status": status,
        "steps": [
            { "number": 0, "name": "Set up job", "status": "success", "started": "2026-12-22T23:04:35Z", "stopped": "2026-12-22T23:04:36Z" },
            { "number": 1, "name": "Pack", "status": "running", "started": "2026-12-22T23:04:36Z", "stopped": null },
            { "number": 2, "name": "Send", "status": "waiting", "started": null, "stopped": null },
            { "number": 3, "name": "Complete job", "status": "waiting", "started": null, "stopped": "2026-12-22T23:04:42Z" },
        ],
    }))
}

fn check(state: Option<CheckState>, from: Option<&str>, to: Option<&str>) -> Check {
    Check {
        name: "publish".into(),
        state,
        started_at: from.map(str::to_owned),
        finished_at: to.map(str::to_owned),
        ..Check::default()
    }
}

fn times(job: &Job) -> (Option<&str>, Option<&str>) {
    (job.started_at.as_deref(), job.finished_at.as_deref())
}

#[test]
fn says_how_far_a_running_job_is() {
    let job = job(&raw("running"), None, "page".into(), None);
    assert_eq!((job.steps_done, job.steps), (1, 4));
    assert_eq!(job.step.as_deref(), Some("Pack"));
    assert_eq!(job.state, Some(CheckState::Pending));
    // Started by its steps, and not finished, whatever they say.
    assert_eq!(times(&job), (Some("2026-12-22T23:04:35Z"), None));
}

#[test]
fn says_when_a_job_ran() {
    let done = check(Some(CheckState::Success), Some("from"), Some("to"));
    let at = |raw: &RawJob, check: Option<&Check>| {
        let job = job(raw, check, "page".into(), Some("the run's"));
        (job.started_at, job.finished_at)
    };
    let both = |from: &str, to: &str| (Some(from.to_owned()), Some(to.to_owned()));
    // As its status says, or else its steps.
    assert_eq!(at(&raw("success"), Some(&done)), both("from", "to"));
    let steps = both("2026-12-22T23:04:35Z", "2026-12-22T23:04:42Z");
    assert_eq!(at(&raw("success"), None), steps);
    // A status from before it moved on says nothing of it now.
    assert_eq!(at(&raw("failure"), Some(&done)), steps);
    // Run again, it hasn't started, whatever its status says of the time before.
    for status in ["waiting", "blocked", "skipped"] {
        assert_eq!(at(&raw(status), Some(&done)), (None, None), "{status}");
    }
    // A running one has started, at the latest when its run did.
    let bare: RawJob = read(json!({ "id": 1, "name": "build", "status": "running" }));
    assert_eq!(at(&bare, None), (Some("the run's".to_owned()), None));
}

#[test]
fn keeps_each_workflows_latest_run() {
    let run = |number: u64, file: &str, event: &str| json!({ "id": number + 100, "index_in_repo": number, "workflow_id": file, "trigger_event": event });
    let runs: Vec<RawRun> = read(json!([
        run(3, "checks.yml", "push"),
        run(5, "checks.yml", "push"),
        run(4, "checks.yml", "pull_request"),
        run(2, "docs.yml", "push"),
    ]));
    let kept: Vec<_> = latest_runs(runs)
        .iter()
        .map(|run| run.index_in_repo)
        .collect();
    assert_eq!(kept, [5, 4, 2]);
}

#[test]
fn tells_runs_jobs_from_other_services_checks() {
    let at = |url: Option<&str>| Check {
        url: url.map(str::to_owned),
        ..Check::default()
    };
    let (runs, others) = by_run(
        &repo(),
        vec![
            at(Some(
                "https://codeberg.org/maya/notebook/actions/runs/7/jobs/1",
            )),
            at(Some(
                "https://codeberg.org/maya/notebook/actions/runs/7/jobs/0/attempt/2",
            )),
            at(Some(
                "https://codeberg.org/maya/notebook/actions/runs/9/jobs/0",
            )),
            at(Some("https://ci.codeberg.org/repos/1/pipeline/7")),
            at(None),
        ],
    );
    let places: Vec<_> = runs
        .iter()
        .map(|(run, jobs)| (*run, jobs.keys().copied().collect::<Vec<_>>()))
        .collect();
    assert_eq!(places, [(7, vec![0, 1]), (9, vec![0])]);
    assert_eq!(others.len(), 2);
}

#[test]
fn joins_a_called_workflows_jobs_to_the_ones_around_them() {
    // As Forgejo 17 lists a workflow whose "call" job calls another one, with the jobs "one"
    // and "two", which is named "Second".
    let file = file_jobs(
        "jobs:\n  first:\n    runs-on: a\n  call:\n    needs: first\n    uses: ./.forgejo/workflows/inner.yml\n  after:\n    needs: call\n    runs-on: a\n",
    );
    let listed: Vec<RawJob> = read(json!([
        { "id": 1, "name": "first", "status": "success", "needs": null },
        { "id": 2, "name": "call", "status": "blocked", "needs": ["first", "__namespace.3cd81b.one", "__namespace.3cd81b.two"] },
        { "id": 3, "name": "after", "status": "blocked", "needs": ["call"] },
        { "id": 4, "name": "one", "status": "running", "needs": ["__namespace..first"] },
        { "id": 5, "name": "Second", "status": "blocked", "needs": ["one", "__namespace..first"] },
    ]));
    let mut jobs = Jobs::default();
    for raw in &listed {
        let page = raw.id.to_string();
        if raw.status == "blocked" {
            jobs.blocked.insert(page.clone());
        }
        jobs.needs
            .insert(page.clone(), raw.needs.clone().unwrap_or_default());
        jobs.jobs.push(job(raw, None, page, None));
    }
    let groups = jobs.grouped(&file);
    let drawn: Vec<_> = groups
        .iter()
        .map(|group| {
            let needs: Vec<_> = group.needs.iter().map(String::as_str).collect();
            (group.key.as_str(), needs, group.jobs.len())
        })
        .collect();
    assert_eq!(
        drawn,
        [
            ("first", vec![], 1),
            // Its job named otherwise than its id can't be told from the list.
            ("call", vec!["first", "job:one"], 0),
            ("after", vec!["call"], 0),
            ("job:one", vec!["first"], 1),
            ("job:Second", vec!["job:one", "first"], 0),
        ]
    );
}

#[test]
fn asks_for_steps_only_when_they_say_more() {
    let passed = check(Some(CheckState::Success), Some("from"), Some("to"));
    let running = check(Some(CheckState::Pending), Some("from"), None);
    // How far it is.
    assert!(steps_say_more(&raw("running"), Some(&running)));
    // When it ran: no status, or one from before it finished.
    assert!(steps_say_more(&raw("success"), None));
    assert!(steps_say_more(&raw("success"), Some(&running)));
    assert!(steps_say_more(&raw("failure"), Some(&passed)));
    // The status says when.
    assert!(!steps_say_more(&raw("success"), Some(&passed)));
    // It hasn't run.
    for status in ["waiting", "blocked", "skipped"] {
        assert!(!steps_say_more(&raw(status), None), "{status}");
    }
}
