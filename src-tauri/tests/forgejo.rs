//! Codeberg and other Forgejo servers. These need a server, so a plain `cargo test` leaves
//! them out: the `codeberg_` ones read a public repository on Codeberg, without signing
//! in (`cargo test --test forgejo -- --ignored codeberg_`).

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::TempRepo;
use tributary_lib::github::Forge;
use tributary_lib::issues::{Tracker, TrackerKind};

/// Forgejo's own repository: open pull requests, and Forgejo Actions on every commit.
const CODEBERG_REPO: &str = "https://codeberg.org/forgejo/forgejo.git";

fn on_codeberg(name: &str) -> TempRepo {
    let repo = TempRepo::new(name);
    repo.git(&["remote", "add", "origin", CODEBERG_REPO]);
    repo
}

/// The open pull requests' numbers and last commits, straight from Codeberg's API.
fn open_pulls() -> Vec<(u64, String)> {
    // As the app does before its first request.
    let _ = rustls::crypto::ring::default_provider().install_default();
    tauri::async_runtime::block_on(async {
        let answer: serde_json::Value = reqwest::Client::builder()
            .user_agent("Tributary tests")
            .build()
            .unwrap()
            .get("https://codeberg.org/api/v1/repos/forgejo/forgejo/pulls?state=open&limit=10")
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        answer
            .as_array()
            .unwrap()
            .iter()
            .map(|pull| {
                (
                    pull["number"].as_u64().unwrap(),
                    pull["head"]["sha"].as_str().unwrap().to_owned(),
                )
            })
            .collect()
    })
}

#[test]
#[ignore = "reads Codeberg"]
fn codeberg_pull_requests_for_the_branch_labels() {
    let repo = on_codeberg("codeberg-pulls");
    let pulls =
        tauri::async_runtime::block_on(tributary_lib::github::open_requests(repo.path())).unwrap();
    println!(
        "{} open pull requests from the repository's own branches",
        pulls.len()
    );
    for pull in &pulls {
        assert_eq!(pull.forge, Forge::Forgejo);
        assert_eq!(pull.remote, "origin");
        assert!(!pull.branch.is_empty());
        assert!(
            pull.url
                .starts_with("https://codeberg.org/forgejo/forgejo/pulls/"),
            "{}",
            pull.url
        );
    }
}

#[test]
#[ignore = "reads Codeberg"]
fn codeberg_pull_request_view() {
    let repo = on_codeberg("codeberg-view");
    let (number, sha) = open_pulls()
        .into_iter()
        .next()
        .expect("an open pull request");
    let details = tauri::async_runtime::block_on(tributary_lib::requests::request_details(
        repo.path(),
        number,
    ))
    .unwrap();
    assert_eq!(details.number, number);
    assert_eq!(details.forge, Forge::Forgejo);
    assert_eq!(details.head_sha.as_deref(), Some(sha.as_str()));
    assert!(!details.title.is_empty() && !details.author.is_empty());
    assert!(!details.base.is_empty() && !details.branch.is_empty());
    println!(
        "#{number}: {} reviews, {} checks, mergeable {:?}",
        details.reviews.len(),
        details.checks.len(),
        details.mergeable
    );

    let conversation =
        tauri::async_runtime::block_on(tributary_lib::reviews::conversation(repo.path(), number))
            .unwrap();
    for comment in &conversation.comments {
        assert!(!comment.author.is_empty() && !comment.created.is_empty());
    }
    println!("#{number}: {} comments", conversation.comments.len());
}

#[test]
#[ignore = "reads Codeberg"]
fn codeberg_commit_checks() {
    let repo = on_codeberg("codeberg-checks");
    // A commit with Forgejo Actions' statuses: the first open pull request's that has any.
    let found = open_pulls().into_iter().find_map(|(_, sha)| {
        let checks =
            tauri::async_runtime::block_on(tributary_lib::ci::commit_checks(repo.path(), sha))
                .unwrap();
        (!checks.checks.is_empty()).then_some(checks)
    });
    let checks = found.expect("a pull request with checks");
    assert_eq!(checks.site, "Codeberg");
    assert!(!checks.can_rerun);
    for check in &checks.checks {
        assert!(!check.name.is_empty());
        let url = check.url.as_deref().unwrap_or_default();
        assert!(url.starts_with("https://"), "{url}");
    }
    // Forgejo Actions name each job's status "workflow / job (event)".
    assert!(
        checks
            .checks
            .iter()
            .any(|check| check.workflow.is_some() && check.trigger.is_some()),
        "{:?}",
        checks
            .checks
            .iter()
            .map(|check| &check.name)
            .collect::<Vec<_>>()
    );
    for check in checks.checks.iter().take(5) {
        println!(
            "{:?} / {} ({:?}): {:?}, {:?} → {:?}",
            check.workflow,
            check.name,
            check.trigger,
            check.state,
            check.started_at,
            check.finished_at
        );
    }
}

#[test]
#[ignore = "reads Codeberg"]
fn codeberg_issues_by_number() {
    let repo = on_codeberg("codeberg-issues");
    let tracker = Tracker {
        kind: TrackerKind::Forgejo,
        site: String::new(),
        keys: Vec::new(),
    };
    let found = tauri::async_runtime::block_on(tributary_lib::issues::issues(
        repo.path(),
        &tracker,
        &["#1".to_owned()],
    ))
    .unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].key, "#1");
    assert!(!found[0].title.is_empty());
    assert!(
        found[0]
            .url
            .starts_with("https://codeberg.org/forgejo/forgejo/")
    );
}
