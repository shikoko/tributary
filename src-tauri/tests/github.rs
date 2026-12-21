//! GitHub, against a stand-in for GitHub's API on this computer (`stand_in`), which answers
//! as GitHub does for a repository `northwind/atlas`. The app is pointed at it with
//! `TRIBUTARY_GITHUB_API`, which only a debug build reads; sign-ins are still kept for
//! github.com, in the tests' own credentials file.

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "github/answers.rs"]
mod answers;
mod common;
mod stand_in;

use answers::{GOOD, ICONS, PAGE, ROOT, THEME, TOUR, answer};
use common::TempRepo;
use serde_json::json;
use stand_in::{Asked, StandIn, wait};
use tributary_lib::github::{CheckState, Forge, account, open_requests};
use tributary_lib::requests::{
    Mergeable, NewRequest, RequestState, ReviewState, create_request, request_details,
};
use tributary_lib::reviews::{self, MergeMethod, MergeRequestOptions};

fn lines(asked: &[Asked]) -> Vec<String> {
    asked.iter().map(Asked::line).collect()
}

/// From a clone to merging a pull request, in one test: each step needs the one before
/// (signing in), and the app keeps what GitHub said for a while.
#[test]
fn from_a_clone_to_merging() {
    common::sign_ins_kept_apart();
    let github = StandIn::start(answer);
    // SAFETY: before the test runs the app's code, which reads it only through
    // `std::env::var`; this file's only test.
    #[allow(unsafe_code)]
    unsafe {
        std::env::set_var("TRIBUTARY_GITHUB_API", &github.root);
    }
    let mut repo = TempRepo::new("github-stand-in");
    repo.git(&[
        "remote",
        "add",
        "origin",
        "git@github.com:northwind/atlas.git",
    ]);
    repo.commit("README.md", "First");

    without_signing_in(&repo, &github);
    signing_in(&github);
    signed_in(&repo, &github);
    reading_one(&repo, &github);
    opening_one(&repo, &github);
    merging(&repo, &github);
}

/// The open pull requests from the repository's own branches (not forks'), without their
/// checks: without a token, GitHub allows few requests.
fn without_signing_in(repo: &TempRepo, github: &StandIn) {
    let pulls = wait(open_requests(repo.path())).unwrap();
    assert_eq!(
        pulls.iter().map(|pull| pull.number).collect::<Vec<_>>(),
        [14, 12, 15, 16]
    );
    assert!(pulls.iter().all(|pull| pull.forge == Forge::GitHub
        && pull.remote == "origin"
        && pull.checks.is_none()));
    let tour = &pulls[1];
    assert_eq!(
        (tour.branch.as_str(), tour.author.as_str()),
        ("feature/tour", "maya-chen")
    );
    assert_eq!(tour.url, format!("{PAGE}/pull/12"));
    assert!(pulls[2].draft && !tour.draft);
    let asked = github.asked();
    assert_eq!(lines(&asked), [format!("GET {ROOT}/pulls")]);
    assert_eq!(asked[0].query, "state=open&per_page=100");
    assert_eq!(asked[0].bearer(), None);
    assert_eq!(
        asked[0].header("accept"),
        Some("application/vnd.github+json")
    );
    assert_eq!(asked[0].header("x-github-api-version"), Some("2022-11-28"));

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
        "Sign in to GitHub first (Settings, Accounts), or open it in the browser."
    );
    // Said as a phrase, so the interface shows it in the language in use.
    assert_eq!(
        serde_json::to_value(&refused).unwrap()["said"],
        json!({ "key": "failed.signInToGitHubOrUseTheBrowser", "values": {} })
    );
    assert!(github.asked().is_empty());
}

fn signing_in(github: &StandIn) {
    let blank = wait(account::sign_in_with_token("  ")).unwrap_err();
    assert_eq!(blank.to_string(), "Paste the token GitHub made for you.");
    let broken = wait(account::sign_in_with_token("ghp_one two")).unwrap_err();
    assert_eq!(broken.to_string(), "Paste the token GitHub made for you.");
    assert!(github.asked().is_empty());
    let wrong = wait(account::sign_in_with_token("ghp_expired")).unwrap_err();
    assert_eq!(
        wrong.to_string(),
        "GitHub didn't accept that token. Check that it was copied whole and hasn't expired."
    );

    let you = wait(account::sign_in_with_token(&format!(" {GOOD}\n"))).unwrap();
    assert_eq!(
        (you.login.as_str(), you.name.as_deref()),
        ("maya-chen", Some("Maya Chen"))
    );
    let asked = github.asked();
    assert_eq!(lines(&asked), ["GET /user", "GET /user"]);
    assert_eq!(asked[1].bearer(), Some(GOOD));
    // Git keeps it for github.com, under the account's login.
    let kept = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join("tributary-tests.credentials"),
    )
    .unwrap();
    assert!(
        kept.contains(&format!("https://maya-chen:{GOOD}@github.com")),
        "{kept}"
    );
    let status = wait(account::status(None)).unwrap();
    assert_eq!(
        status.account.map(|account| account.login).as_deref(),
        Some("maya-chen")
    );
    assert!(!status.token_rejected && status.can_keep_token);
    github.asked();
}

/// Signed in: each pull request's checks, from its check runs, or else its commit statuses.
/// Asked again, the list is asked for with its ETag, which costs nothing when unchanged.
fn signed_in(repo: &TempRepo, github: &StandIn) {
    let pulls = wait(open_requests(repo.path())).unwrap();
    let checks: Vec<_> = pulls
        .iter()
        .map(|pull| (pull.number, pull.checks))
        .collect();
    assert_eq!(
        checks,
        [
            (14, Some(CheckState::Failure)),
            (12, Some(CheckState::Pending)),
            (15, Some(CheckState::Pending)),
            (16, None)
        ]
    );
    let asked = github.asked();
    assert!(
        asked.iter().all(|asked| asked.bearer() == Some(GOOD)),
        "{asked:?}"
    );
    // The check runs of each, and the statuses of those without any.
    assert_eq!(
        asked
            .iter()
            .filter(|asked| asked.path.ends_with("/check-runs"))
            .count(),
        4
    );
    assert_eq!(
        asked
            .iter()
            .filter(|asked| asked.path.ends_with("/status"))
            .map(Asked::line)
            .collect::<Vec<_>>(),
        [
            format!("GET {ROOT}/commits/{THEME}/status"),
            format!("GET {ROOT}/commits/{ICONS}/status")
        ]
    );

    assert_eq!(wait(open_requests(repo.path())).unwrap().len(), 4);
    let again = github.asked();
    let list = again
        .iter()
        .find(|asked| asked.path == format!("{ROOT}/pulls"))
        .unwrap();
    assert_eq!(list.header("if-none-match"), Some("\"pulls-1\""));
}

/// One pull request in full: reviews (each person's latest say, and who's asked), checks
/// named by their workflow, without runs a newer one replaced, and whether it can merge.
fn reading_one(repo: &TempRepo, github: &StandIn) {
    let pull = wait(request_details(repo.path(), 12)).unwrap();
    assert_eq!(
        (pull.state, pull.mergeable),
        (RequestState::Open, Some(Mergeable::Ready))
    );
    assert_eq!(
        (pull.base.as_str(), pull.branch.as_str()),
        ("main", "feature/tour")
    );
    assert_eq!(
        (pull.body.as_str(), pull.comments),
        ("Shows new people around.", 5)
    );
    assert_eq!(
        (pull.additions, pull.deletions, pull.files),
        (Some(120), Some(8), Some(6))
    );
    assert_eq!(pull.head_sha.as_deref(), Some(TOUR));
    let reviews: Vec<_> = pull
        .reviews
        .iter()
        .map(|review| (review.author.as_str(), review.state))
        .collect();
    assert_eq!(
        reviews,
        [
            ("lena-ortiz", ReviewState::Approved),
            ("theo-park", ReviewState::Commented),
            ("sam-okafor", ReviewState::Requested),
            ("Design", ReviewState::Requested),
        ]
    );
    let mut checks: Vec<_> = pull
        .checks
        .iter()
        .map(|check| {
            (
                check.name.as_str(),
                check.state,
                check.workflow.as_deref(),
                check.trigger.as_deref(),
                check.detail.as_deref(),
            )
        })
        .collect();
    checks.sort_by_key(|check| check.0);
    assert_eq!(
        checks,
        [
            (
                "Lint",
                Some(CheckState::Pending),
                Some("Checks"),
                Some("on the pull request"),
                Some("Queued")
            ),
            (
                "Preview",
                Some(CheckState::Success),
                None,
                None,
                Some("Preview ready")
            ),
            (
                "Tests",
                Some(CheckState::Success),
                Some("Checks"),
                Some("on the pull request"),
                None
            ),
        ]
    );
    github.asked();

    let missing = wait(request_details(repo.path(), 99)).unwrap_err();
    assert_eq!(
        missing.to_string(),
        "GitHub didn't show pull request #99: it isn't there, or this repository is private and you're not signed in."
    );
    github.asked();
}

/// Opening one: people and the organization's teams asked for reviews, without the author
/// or email addresses; and GitHub's reason when it won't.
fn opening_one(repo: &TempRepo, github: &StandIn) {
    let reviewers = [
        "@lena-ortiz",
        "@northwind/design",
        "@maya-chen",
        "rosa@example.com",
        "@elsewhere/team",
    ];
    let opening = NewRequest {
        branch: "feature/icons".into(),
        base: "main".into(),
        title: "  New icons ".into(),
        body: "Rounder, and readable at 16 px.".into(),
        draft: true,
        reviewers: reviewers.iter().map(|name| name.to_string()).collect(),
    };
    let opened = wait(create_request(repo.path(), opening)).unwrap();
    assert_eq!(
        (opened.number, opened.title.as_str(), opened.draft),
        (17, "New icons", true)
    );
    assert_eq!(
        (opened.branch.as_str(), opened.remote.as_str()),
        ("feature/icons", "origin")
    );
    let asked = github.asked();
    assert_eq!(
        lines(&asked),
        [
            format!("POST {ROOT}/pulls"),
            format!("POST {ROOT}/pulls/17/requested_reviewers")
        ]
    );
    assert_eq!(
        asked[0].body,
        json!({ "title": "New icons", "head": "feature/icons", "base": "main", "body": "Rounder, and readable at 16 px.", "draft": true })
    );
    assert_eq!(
        asked[1].body,
        json!({ "reviewers": ["lena-ortiz"], "team_reviewers": ["design"] })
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
        "GitHub didn't open it: A pull request already exists for northwind:feature/tour."
    );
    github.asked();
}

fn merging(repo: &TempRepo, github: &StandIn) {
    let squash = MergeRequestOptions {
        method: MergeMethod::Squash,
        title: " Welcome tour for new notebooks (#12) ".into(),
        message: "Shows new people around.\n".into(),
        delete_branch: true,
    };
    let merged = wait(reviews::merge(repo.path(), 12, squash)).unwrap();
    assert_eq!(merged, "Merged #12 and deleted feature/tour");
    let asked = github.asked();
    assert_eq!(
        lines(&asked),
        [
            format!("PUT {ROOT}/pulls/12/merge"),
            format!("GET {ROOT}/pulls/12"),
            format!("DELETE {ROOT}/git/refs/heads/feature/tour")
        ]
    );
    assert_eq!(
        asked[0].body,
        json!({ "merge_method": "squash", "commit_title": "Welcome tour for new notebooks (#12)", "commit_message": "Shows new people around." })
    );

    // A rebase has no commit of its own to name.
    let rebase = MergeRequestOptions {
        method: MergeMethod::Rebase,
        title: "Sync stops on a rename".into(),
        message: String::new(),
        delete_branch: false,
    };
    let refused = wait(reviews::merge(repo.path(), 14, rebase)).unwrap_err();
    assert_eq!(
        refused.to_string(),
        "GitHub couldn't merge it: Pull Request is not mergeable"
    );
    let asked = github.asked();
    assert_eq!(asked[0].body, json!({ "merge_method": "rebase" }));

    let bitbucket_only = MergeRequestOptions {
        method: MergeMethod::FastForward,
        title: String::new(),
        message: String::new(),
        delete_branch: false,
    };
    let refused = wait(reviews::merge(repo.path(), 12, bitbucket_only)).unwrap_err();
    assert_eq!(
        refused.to_string(),
        "Only Bitbucket merges that way: pick another."
    );
    assert!(github.asked().is_empty());
}
