//! GitLab, against a stand-in for gitlab.com's API on this computer (`stand_in`), which
//! answers as GitLab does for a project `northwind/atlas` (`gitlab/answers.rs`). The app is
//! pointed at it with `TRIBUTARY_GITLAB_API`, which only a debug build reads; sign-ins are
//! still kept for gitlab.com, in the tests' own credentials file.

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "gitlab/answers.rs"]
mod answers;
mod common;
mod stand_in;

use answers::{GOOD, PAGE, PROJECT, answer};
use common::TempRepo;
use serde_json::json;
use stand_in::{Asked, StandIn, wait};
use tributary_lib::accounts;
use tributary_lib::github::{CheckState, Forge, open_requests};
use tributary_lib::requests::{
    Mergeable, NewRequest, RequestState, ReviewState, create_request, request_details,
};
use tributary_lib::reviews::{self, MergeMethod, MergeRequestOptions};

fn lines(asked: &[Asked]) -> Vec<String> {
    asked.iter().map(Asked::line).collect()
}

/// From a clone to merging a merge request, in one test: each step needs the one before
/// (signing in), and the app keeps what GitLab said for a while.
#[test]
fn from_a_clone_to_merging() {
    common::sign_ins_kept_apart();
    let gitlab = StandIn::start(answer);
    // SAFETY: before the test runs the app's code, which reads it only through
    // `std::env::var`; this file's only test.
    #[allow(unsafe_code)]
    unsafe {
        std::env::set_var("TRIBUTARY_GITLAB_API", &gitlab.root);
    }
    let mut repo = TempRepo::new("gitlab-stand-in");
    repo.git(&[
        "remote",
        "add",
        "origin",
        "git@gitlab.com:northwind/atlas.git",
    ]);
    repo.commit("README.md", "First");

    without_signing_in(&repo, &gitlab);
    signing_in(&gitlab);
    signed_in(&repo, &gitlab);
    reading_one(&repo, &gitlab);
    opening_one(&repo, &gitlab);
    merging(&repo, &gitlab);
}

/// A public project's open merge requests from its own branches (not forks'), without their
/// pipelines, which take a request each.
fn without_signing_in(repo: &TempRepo, gitlab: &StandIn) {
    let requests = wait(open_requests(repo.path())).unwrap();
    assert_eq!(
        requests
            .iter()
            .map(|request| request.number)
            .collect::<Vec<_>>(),
        [21, 22, 24]
    );
    assert!(
        requests
            .iter()
            .all(|request| request.forge == Forge::GitLab && request.checks.is_none())
    );
    assert_eq!(requests[0].url, format!("{PAGE}/-/merge_requests/21"));
    assert_eq!(
        (requests[0].branch.as_str(), requests[0].author.as_str()),
        ("feature/tour", "maya-chen")
    );
    // A draft either way: "WIP:" from before GitLab 14, or marked as one.
    assert!(!requests[0].draft && requests[1].draft && requests[2].draft);
    let asked = gitlab.asked();
    assert_eq!(lines(&asked), [format!("GET {PROJECT}/merge_requests")]);
    assert_eq!(asked[0].query, "state=opened&per_page=100");
    assert_eq!(asked[0].header("private-token"), None);

    let opening = NewRequest {
        branch: "feature/icons".into(),
        base: "main".into(),
        title: "Icons".into(),
        body: String::new(),
        draft: false,
        reviewers: Vec::new(),
    };
    let refused = wait(create_request(repo.path(), opening)).unwrap_err();
    assert_eq!(
        refused.to_string(),
        "Git has no token for this GitLab server yet: push or fetch once to sign in, or open it in the browser."
    );
    assert!(gitlab.asked().is_empty());
}

fn signing_in(gitlab: &StandIn) {
    let blank = wait(accounts::gitlab_sign_in("gitlab.com", " ")).unwrap_err();
    assert_eq!(blank.to_string(), "Paste the token GitLab made for you.");
    assert!(gitlab.asked().is_empty());
    let wrong = wait(accounts::gitlab_sign_in("gitlab.com", "glpat-expired")).unwrap_err();
    assert_eq!(
        wrong.to_string(),
        "GitLab didn't accept that token. Check that it was copied whole and hasn't expired."
    );
    // Tried as a personal access token, then as an OAuth one.
    let asked = gitlab.asked();
    assert_eq!(lines(&asked), ["GET /api/v4/user", "GET /api/v4/user"]);
    assert_eq!(asked[0].header("private-token"), Some("glpat-expired"));
    assert_eq!(asked[1].bearer(), Some("glpat-expired"));

    let you = wait(accounts::gitlab_sign_in(
        "https://gitlab.com/",
        &format!(" {GOOD}\n"),
    ))
    .unwrap();
    assert_eq!(
        (you.username.as_str(), you.name.as_deref()),
        ("maya-chen", Some("Maya Chen"))
    );
    let asked = gitlab.asked();
    assert_eq!(asked.last().unwrap().header("private-token"), Some(GOOD));
    let kept = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join("tributary-tests.credentials"),
    )
    .unwrap();
    assert!(
        kept.contains(&format!("https://maya-chen:{GOOD}@gitlab.com")),
        "{kept}"
    );
}

/// Signed in: each merge request's latest pipeline.
fn signed_in(repo: &TempRepo, gitlab: &StandIn) {
    let requests = wait(open_requests(repo.path())).unwrap();
    let checks: Vec<_> = requests
        .iter()
        .map(|request| (request.number, request.checks))
        .collect();
    assert_eq!(
        checks,
        [
            (21, Some(CheckState::Failure)),
            (22, Some(CheckState::Pending)),
            (24, None)
        ]
    );
    let asked = gitlab.asked();
    assert!(
        asked
            .iter()
            .all(|asked| asked.header("private-token") == Some(GOOD)),
        "{asked:?}"
    );
    let pipelines: Vec<_> = asked
        .iter()
        .filter(|asked| asked.path.ends_with("/pipelines"))
        .collect();
    assert_eq!(pipelines.len(), 3);
    assert!(pipelines.iter().all(|asked| asked.query == "per_page=1"));
}

/// One merge request in full: who approved it and who's still asked, its pipeline's jobs (one
/// allowed to fail holds nothing up), and whether it can merge.
fn reading_one(repo: &TempRepo, gitlab: &StandIn) {
    let request = wait(request_details(repo.path(), 21)).unwrap();
    assert_eq!(
        (request.state, request.mergeable),
        (RequestState::Open, Some(Mergeable::Ready))
    );
    assert_eq!(
        (request.base.as_str(), request.branch.as_str()),
        ("main", "feature/tour")
    );
    assert_eq!(request.body, "Shows new people around.");
    assert_eq!(request.head_sha.as_deref(), Some("2".repeat(40).as_str()));
    let reviews: Vec<_> = request
        .reviews
        .iter()
        .map(|review| (review.author.as_str(), review.state))
        .collect();
    assert_eq!(
        reviews,
        [
            ("lena-ortiz", ReviewState::Approved),
            ("sam-okafor", ReviewState::Requested)
        ]
    );
    let mut checks: Vec<_> = request
        .checks
        .iter()
        .map(|check| (check.name.as_str(), check.state, check.detail.as_deref()))
        .collect();
    checks.sort_by_key(|check| check.0);
    assert_eq!(
        checks,
        [
            ("build", Some(CheckState::Success), Some("build")),
            ("deploy", None, Some("deploy")),
            ("lint", None, Some("test")),
            ("test", Some(CheckState::Failure), Some("test")),
        ]
    );
    gitlab.asked();

    let missing = wait(request_details(repo.path(), 99)).unwrap_err();
    assert_eq!(
        missing.to_string(),
        "GitLab didn't show merge request !99: it isn't there, or this project is private and git has no token for it."
    );
    gitlab.asked();
}

/// Opening one: a draft by its title, reviewers by their ids (looked up by user name; teams
/// and email addresses left out); and GitLab's reason when it won't.
fn opening_one(repo: &TempRepo, gitlab: &StandIn) {
    let reviewers = ["@lena-ortiz", "@northwind/design", "rosa@example.com"];
    let opening = NewRequest {
        branch: "feature/icons".into(),
        base: "main".into(),
        title: " New icons ".into(),
        body: "Rounder, and readable at 16 px.".into(),
        draft: true,
        reviewers: reviewers.iter().map(|name| name.to_string()).collect(),
    };
    let opened = wait(create_request(repo.path(), opening)).unwrap();
    assert_eq!(
        (opened.number, opened.title.as_str(), opened.draft),
        (25, "Draft: New icons", true)
    );
    let asked = gitlab.asked();
    let created = asked.iter().find(|asked| asked.method == "POST").unwrap();
    assert_eq!(
        created.body,
        json!({ "source_branch": "feature/icons", "target_branch": "main", "title": "Draft: New icons", "description": "Rounder, and readable at 16 px.", "reviewer_ids": [31] })
    );
    assert_eq!(
        asked
            .iter()
            .filter(|asked| asked.path == "/api/v4/users")
            .count(),
        1
    );

    let again = NewRequest {
        branch: "feature/tour".into(),
        base: "main".into(),
        title: "Tour".into(),
        body: String::new(),
        draft: false,
        reviewers: Vec::new(),
    };
    let refused = wait(create_request(repo.path(), again)).unwrap_err();
    assert_eq!(
        refused.to_string(),
        "GitLab didn't open it: Another open merge request already exists for this source branch: !21"
    );
    gitlab.asked();
}

fn merging(repo: &TempRepo, gitlab: &StandIn) {
    let squash = MergeRequestOptions {
        method: MergeMethod::Squash,
        title: " Welcome tour for new notebooks (!21) ".into(),
        message: "Shows new people around.\n".into(),
        delete_branch: true,
    };
    assert_eq!(
        wait(reviews::merge(repo.path(), 21, squash)).unwrap(),
        "Merged !21 and deleted its branch"
    );
    let asked = gitlab.asked();
    let merged = asked.iter().find(|asked| asked.method == "PUT").unwrap();
    assert_eq!(merged.path, format!("{PROJECT}/merge_requests/21/merge"));
    assert_eq!(
        merged.body,
        json!({ "squash": true, "should_remove_source_branch": true, "squash_commit_message": "Welcome tour for new notebooks (!21)\n\nShows new people around." })
    );

    let plain = MergeRequestOptions {
        method: MergeMethod::Merge,
        title: String::new(),
        message: String::new(),
        delete_branch: false,
    };
    let refused = wait(reviews::merge(repo.path(), 22, plain)).unwrap_err();
    assert_eq!(
        refused.to_string(),
        "GitLab couldn't merge it: 405 Method Not Allowed"
    );
    let asked = gitlab.asked();
    let tried = asked.iter().find(|asked| asked.method == "PUT").unwrap();
    assert_eq!(
        tried.body,
        json!({ "squash": false, "should_remove_source_branch": false })
    );
}
