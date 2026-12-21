//! Bitbucket Cloud itself. These need bitbucket.org, so a plain `cargo test` leaves them
//! out (`cargo test --test bitbucket_live -- --ignored`):
//!
//! - the `bitbucket_` ones read a public repository, signed in only if the `account_`
//!   one, running beside them, has signed in by then;
//! - the `account_` one signs in to a Bitbucket account and writes to one of its
//!   repositories: a branch, a pull request, comments, a task, a draft and a merge, and,
//!   when the repository has Pipelines turned on, a pipeline that fails on purpose, run
//!   again. It needs the account's email, an API token with the scopes Tributary lists, and
//!   the repository, in `BITBUCKET_TEST_EMAIL`, `BITBUCKET_TEST_TOKEN` and
//!   `BITBUCKET_TEST_REPO` (like "northwind/sandbox"), and passes without doing anything
//!   when they aren't set.
//!
//! Bitbucket allows a computer that isn't signed in 60 requests an hour, so the `bitbucket_`
//! ones ask for little; when Bitbucket says there were too many, they stop there and pass.

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use common::TempRepo;
use tributary_lib::actions::Action;
use tributary_lib::bitbucket::account;
use tributary_lib::forks::{Fork, ForkForge, ForkParent, SyncBy};
use tributary_lib::github::{CheckState, Forge, open_requests};
use tributary_lib::requests::{
    NewRequest, RequestChange, RequestState, change_request, create_request, recent_requests,
    request_details,
};
use tributary_lib::reviews::{self, MergeMethod, MergeRequestOptions};

#[path = "bitbucket_live/public.rs"]
mod public;
#[path = "bitbucket_live/sandbox.rs"]
mod sandbox;

/// The app's work, waited for.
fn wait<T>(work: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(work)
}

/// The account and repository the `account_` test writes to, from the environment, if
/// they're set.
struct Sandbox {
    email: String,
    token: String,
    /// Like "northwind/sandbox".
    repo: String,
}

fn sandbox_from_env() -> Option<Sandbox> {
    let var = |name: &str| {
        std::env::var(name)
            .ok()
            .filter(|value| !value.trim().is_empty())
    };
    match (
        var("BITBUCKET_TEST_EMAIL"),
        var("BITBUCKET_TEST_TOKEN"),
        var("BITBUCKET_TEST_REPO"),
    ) {
        (Some(email), Some(token), Some(repo)) => Some(Sandbox { email, token, repo }),
        _ => {
            println!(
                "BITBUCKET_TEST_EMAIL, BITBUCKET_TEST_TOKEN and BITBUCKET_TEST_REPO aren't all set: nothing to do."
            );
            None
        }
    }
}

/// A request to Bitbucket's API as the sandbox's account, for what the app doesn't do
/// itself: its answer, None when Bitbucket said no.
fn as_sandbox(
    sandbox: &Sandbox,
    method: reqwest::Method,
    path: &str,
    body: Option<serde_json::Value>,
) -> Option<serde_json::Value> {
    wait(async {
        let request = reqwest::Client::builder()
            .user_agent("Tributary tests")
            .build()
            .unwrap()
            .request(method, format!("https://api.bitbucket.org/2.0{path}"))
            .basic_auth(&sandbox.email, Some(&sandbox.token));
        let request = match body {
            Some(body) => request.json(&body),
            None => request,
        };
        let answer = request.send().await.unwrap();
        if !answer.status().is_success() {
            println!("{path}: {}", answer.status());
            return None;
        }
        answer.json().await.ok()
    })
}

/// The sandbox's pipeline, on the test's branches only: its second command fails, so the
/// app has a failed step to say why of.
const TEST_PIPELINE: &str = "pipelines:
  branches:
    'tributary-test/**':
      - step:
          name: Fails on purpose
          script:
            - echo \"Tributary's test\"
            - test -f no-such-file
";

/// The test pipeline of `head`, pushed to `branch`: drawn once it's done, why its step failed,
/// and run again. The workspace's build minutes are few (50 a month on Bitbucket's free plan),
/// so the run started again is stopped at once, and a pipeline Bitbucket pauses, as it does
/// once they're used up, is said and left. `unsure` when Pipelines may be off: then no
/// pipeline within a minute means it is.
fn pipeline_checks(sandbox: &Sandbox, repo: &TempRepo, head: &str, branch: &str, unsure: bool) {
    let started = Instant::now();
    let deadline = started + Duration::from_secs(300);
    let run = loop {
        let runs = wait(tributary_lib::ci::commit_runs(repo.path(), head.to_owned())).unwrap();
        if unsure && runs.runs.is_empty() && started.elapsed() > Duration::from_secs(60) {
            println!(
                "No pipeline started for {head} in a minute: Pipelines seems to be off for {}, so its steps aren't checked.",
                sandbox.repo
            );
            return;
        }
        if let Some(run) = runs
            .runs
            .iter()
            .find(|run| run.state.is_some_and(|state| state != CheckState::Pending))
        {
            break run.clone();
        }
        if let Some(stage) = paused(sandbox, head) {
            println!(
                "Bitbucket paused the pipeline ({stage}): the workspace may be out of build minutes, so it isn't checked."
            );
            return;
        }
        assert!(Instant::now() < deadline, "no finished pipeline: {runs:?}");
        std::thread::sleep(Duration::from_secs(10));
    };
    if run.state != Some(CheckState::Failure) {
        // What Bitbucket says of it now, beside what the app made of it then.
        let number = run.url.as_deref().and_then(|url| url.rsplit('/').next());
        let path = format!(
            "/repositories/{}/pipelines/{}",
            sandbox.repo,
            number.unwrap_or_default()
        );
        let now = as_sandbox(sandbox, reqwest::Method::GET, &path, None);
        panic!(
            "{run:?}\nnot failed; Bitbucket now says its state is {}",
            now.map(|pipeline| pipeline["state"].to_string())
                .unwrap_or_default()
        );
    }
    assert_eq!(
        run.trigger.as_deref(),
        Some(format!("on push to {branch}").as_str())
    );
    let step = &run.groups[0].jobs[0];
    assert_eq!(step.name, "Fails on purpose");
    let url = step.url.clone().unwrap();
    // A step's log can come a little after the step has ended.
    let deadline = Instant::now() + Duration::from_secs(90);
    let why = loop {
        let why = wait(tributary_lib::ci_log::check_log(repo.path(), url.clone())).unwrap();
        if why.missing.is_none() || Instant::now() > deadline {
            break why;
        }
        std::thread::sleep(Duration::from_secs(10));
    };
    if why.missing.is_some() {
        log_answer(sandbox, &url);
    }
    assert_eq!(why.missing, None, "{why:?}");
    assert_eq!(why.step.as_deref(), Some("test -f no-such-file"), "{why:?}");
    assert_eq!(
        why.steps
            .iter()
            .map(|step| (step.name.as_str(), step.state))
            .collect::<Vec<_>>(),
        [
            ("Build setup", Some(CheckState::Success)),
            ("echo \"Tributary's test\"", Some(CheckState::Success)),
            ("test -f no-such-file", Some(CheckState::Failure)),
        ]
    );
    assert!(why.can_rerun);
    let again = match wait(tributary_lib::ci_log::rerun_job(repo.path(), url)) {
        Err(error) if error.to_string().contains("build minutes") => {
            println!("Bitbucket didn't run it again: {error}");
            return;
        }
        again => again.unwrap(),
    };
    println!("{again}");
    // Stopped before it uses any: it's enough that Bitbucket started it.
    let number: u64 = again
        .strip_prefix("Running the pipeline again, as #")
        .and_then(|rest| rest.split(|c: char| !c.is_ascii_digit()).next())
        .and_then(|digits| digits.parse().ok())
        .unwrap_or_else(|| panic!("no build number in {again:?}"));
    let path = format!("/repositories/{}/pipelines/{number}", sandbox.repo);
    let started = as_sandbox(sandbox, reqwest::Method::GET, &path, None)
        .unwrap_or_else(|| panic!("pipeline #{number} isn't there"));
    let uuid = started["uuid"].as_str().unwrap().replace(['{', '}'], "");
    let stop = format!(
        "/repositories/{}/pipelines/%7B{uuid}%7D/stopPipeline",
        sandbox.repo
    );
    as_sandbox(sandbox, reqwest::Method::POST, &stop, None);
}

/// What Bitbucket answers for the log of the step at `url` (its page), without following a
/// redirect: its status, where it sends the request (the host only, as the address is signed)
/// and the start of its body. For when the app couldn't read it.
fn log_answer(sandbox: &Sandbox, url: &str) {
    let Some((build, step)) = url
        .split_once("/pipelines/results/")
        .and_then(|(_, rest)| rest.split_once("/steps/"))
    else {
        return println!("No pipeline step in {url}");
    };
    let step = step.replace("%7B", "").replace("%7D", "");
    let path = format!("/repositories/{}/pipelines/{build}", sandbox.repo);
    let Some(pipeline) = as_sandbox(sandbox, reqwest::Method::GET, &path, None) else {
        return;
    };
    let pipeline = pipeline["uuid"]
        .as_str()
        .unwrap_or_default()
        .replace(['{', '}'], "");
    let log = format!(
        "https://api.bitbucket.org/2.0/repositories/{}/pipelines/%7B{pipeline}%7D/steps/%7B{step}%7D/log",
        sandbox.repo
    );
    wait(async {
        let answer = reqwest::Client::builder()
            .user_agent("Tributary tests")
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap()
            .get(&log)
            .basic_auth(&sandbox.email, Some(&sandbox.token))
            .send()
            .await
            .unwrap();
        let status = answer.status();
        let to = answer
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|location| location.to_str().ok())
            .and_then(|location| reqwest::Url::parse(location).ok())
            .and_then(|location| location.host_str().map(str::to_owned));
        let body = answer.text().await.unwrap_or_default();
        println!(
            "The step's log: {status}, to {to:?}: {}",
            body.chars().take(300).collect::<String>()
        );
    });
}

/// The stage of `head`'s pipeline when Bitbucket has paused or halted it, as it does once the
/// workspace's build minutes are used up (the test pipeline has no manual step to pause it).
fn paused(sandbox: &Sandbox, head: &str) -> Option<String> {
    let path = format!(
        "/repositories/{}/pipelines/?target.commit.hash={head}&sort=-created_on",
        sandbox.repo
    );
    let found = as_sandbox(sandbox, reqwest::Method::GET, &path, None)?;
    found["values"].as_array()?.iter().find_map(|pipeline| {
        let stage = pipeline["state"]["stage"]["name"].as_str()?;
        matches!(stage, "PAUSED" | "HALTED").then(|| stage.to_owned())
    })
}
