//! Bitbucket Cloud itself. These need bitbucket.org, so a plain `cargo test` leaves them
//! out (`cargo test --test bitbucket_live -- --ignored`):
//!
//! - the `bitbucket_` ones read a public repository, signed in only if the `account_`
//!   one, running beside them, has signed in by then;
//! - the `account_` one signs in to a Bitbucket account and writes to one of its
//!   repositories: a branch, a pull request, comments and a merge. It needs the account's
//!   email, an API token with the scopes Tributary lists, and the repository, in
//!   `BITBUCKET_TEST_EMAIL`, `BITBUCKET_TEST_TOKEN` and `BITBUCKET_TEST_REPO` (like
//!   "northwind/sandbox"), and passes without doing anything when they aren't set.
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
use tributary_lib::github::{Forge, open_requests};
use tributary_lib::requests::{NewRequest, RequestState, create_request, request_details};
use tributary_lib::reviews::{self, MergeMethod, MergeRequestOptions};

/// Atlassian's interface library: public, with open pull requests and builds on them.
const PUBLIC_REPO: &str = "https://bitbucket.org/atlassian/aui.git";
const PUBLIC_API: &str = "https://api.bitbucket.org/2.0/repositories/atlassian/aui";

/// The app's work, waited for.
fn wait<T>(work: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(work)
}

fn on_bitbucket(name: &str) -> TempRepo {
    let repo = TempRepo::new(name);
    repo.git(&["remote", "add", "origin", PUBLIC_REPO]);
    repo
}

/// Whether Bitbucket said there were too many requests from this computer: not something
/// these tests can do anything about.
fn slowed_down(error: &impl std::fmt::Display) -> bool {
    let slowed = error.to_string().contains("slow down");
    if slowed {
        println!("Bitbucket asked to slow down: stopping here. {error}");
    }
    slowed
}

/// The open pull requests from the repository's own branches, newest first: their numbers,
/// straight from Bitbucket's API.
fn open_pulls() -> Option<Vec<u64>> {
    // As the app does before its first request.
    tributary_lib::github::install_tls_provider();
    wait(async {
        let answer = reqwest::Client::builder()
            .user_agent("Tributary tests")
            .build()
            .unwrap()
            .get(format!(
                "{PUBLIC_API}/pullrequests?state=OPEN&pagelen=10&fields=values.id,values.source.repository.full_name"
            ))
            .send()
            .await
            .unwrap();
        if answer.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
            println!("Bitbucket asked to slow down: stopping here.");
            return None;
        }
        let page: serde_json::Value = answer.json().await.unwrap();
        Some(
            page["values"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|pull| pull["source"]["repository"]["full_name"] == "atlassian/aui")
                .map(|pull| pull["id"].as_u64().unwrap())
                .collect(),
        )
    })
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_pull_requests_for_the_branch_labels() {
    let repo = on_bitbucket("bitbucket-pulls");
    let pulls = match wait(open_requests(repo.path())) {
        Ok(pulls) => pulls,
        Err(error) if slowed_down(&error) => return,
        Err(error) => panic!("{error}"),
    };
    println!(
        "{} open pull requests from the repository's own branches",
        pulls.len()
    );
    for pull in &pulls {
        assert_eq!(pull.forge, Forge::Bitbucket);
        assert_eq!(pull.remote, "origin");
        assert!(!pull.branch.is_empty() && !pull.author.is_empty());
        assert!(
            pull.url
                .starts_with("https://bitbucket.org/atlassian/aui/pull-requests/"),
            "{}",
            pull.url
        );
    }
    println!(
        "{} with builds",
        pulls.iter().filter(|pull| pull.checks.is_some()).count()
    );
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_pull_request_view() {
    let repo = on_bitbucket("bitbucket-view");
    let Some(pulls) = open_pulls() else { return };
    let number = *pulls.first().expect("an open pull request");
    let details = match wait(request_details(repo.path(), number)) {
        Ok(details) => details,
        Err(error) if slowed_down(&error) => return,
        Err(error) => panic!("{error}"),
    };
    assert_eq!(details.number, number);
    assert_eq!(details.forge, Forge::Bitbucket);
    assert!(matches!(
        details.state,
        RequestState::Open | RequestState::Draft
    ));
    assert!(!details.title.is_empty() && !details.author.is_empty());
    assert!(!details.base.is_empty() && !details.branch.is_empty());
    // Whole ids, from the changed files' links: the commits aren't fetched here.
    for id in [&details.base_sha, &details.head_sha].into_iter().flatten() {
        assert!(id.len() == 40 || id.len() == 12, "{id}");
    }
    println!(
        "#{number}: {} reviews, {} builds, {:?} files, mergeable {:?}",
        details.reviews.len(),
        details.checks.len(),
        details.files,
        details.mergeable
    );

    let talk = match wait(reviews::conversation(repo.path(), number)) {
        Ok(talk) => talk,
        Err(error) if slowed_down(&error) => return,
        Err(error) => panic!("{error}"),
    };
    // Who `you` are isn't checked: the `account_` test, in this same process, may have
    // signed in by now.
    assert!(!talk.merge_methods.is_empty());
    for comment in &talk.comments {
        assert!(!comment.author.is_empty() && !comment.created.is_empty());
        assert!(comment.line.is_none() || comment.path.is_some());
    }
    println!(
        "#{number}: {} comments; merges with {:?}",
        talk.comments.len(),
        talk.merge_methods
    );
}

#[test]
#[ignore = "reads Bitbucket"]
fn bitbucket_commit_builds() {
    let repo = on_bitbucket("bitbucket-builds");
    let Some(pulls) = open_pulls() else { return };
    // The first open pull request with builds: its last commit's.
    for number in pulls.into_iter().take(3) {
        let details = match wait(request_details(repo.path(), number)) {
            Ok(details) => details,
            Err(error) if slowed_down(&error) => return,
            Err(error) => panic!("{error}"),
        };
        let Some(head) = details.head_sha else {
            continue;
        };
        let checks = match wait(tributary_lib::ci::commit_checks(repo.path(), head)) {
            Ok(checks) => checks,
            Err(error) if slowed_down(&error) => return,
            Err(error) => panic!("{error}"),
        };
        if checks.checks.is_empty() {
            continue;
        }
        assert_eq!(checks.site, "Bitbucket");
        assert!(!checks.can_rerun);
        for check in &checks.checks {
            assert!(!check.name.is_empty());
            let url = check.url.as_deref().unwrap_or_default();
            assert!(url.is_empty() || url.starts_with("https://"), "{url}");
            println!(
                "{:?} / {} ({:?}): {:?}",
                check.workflow, check.name, check.trigger, check.state
            );
        }
        return;
    }
    println!("None of the first open pull requests had builds.");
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

/// Every step from signing in to merging a pull request, on a repository of the account's
/// own: in one test, as each step needs the one before.
#[test]
#[ignore = "writes to a Bitbucket repository"]
fn account_from_signing_in_to_merging() {
    let Some(sandbox) = sandbox_from_env() else {
        return;
    };
    common::sign_ins_kept_apart();
    tributary_lib::github::install_tls_provider();

    // Signing in keeps the token for the API and for git.
    let you = wait(account::sign_in(&sandbox.email, &sandbox.token)).unwrap();
    assert!(!you.username.is_empty());
    assert_eq!(you.git_note, None);
    let status = wait(account::status()).unwrap();
    assert_eq!(
        status.account.map(|found| found.username),
        Some(you.username.clone())
    );

    // The repository is among yours, and git clones it with the sign-in it keeps.
    let repos = wait(account::repositories()).unwrap();
    let listed = repos
        .iter()
        .find(|listed| {
            format!("{}/{}", listed.owner, listed.name).eq_ignore_ascii_case(&sandbox.repo)
        })
        .unwrap_or_else(|| {
            panic!(
                "{} isn't among {:?}",
                sandbox.repo,
                repos
                    .iter()
                    .map(|r| format!("{}/{}", r.owner, r.name))
                    .collect::<Vec<_>>()
            )
        });
    assert_eq!(listed.forge, "Bitbucket");
    let mut repo = TempRepo::empty("bitbucket-account");
    repo.git(&["clone", "--quiet", &listed.url, "."]);
    let base = repo.git(&["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
    let base = base.trim_start_matches("origin/").to_owned();

    // A branch of its own, pushed with the sign-in git keeps.
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let branch = format!("tributary-test/{seconds}");
    repo.git(&["switch", "--quiet", "--create", &branch]);
    // A file of the run's own: each run's pull request is merged, so a file an earlier run
    // added is already there, and two runs at once don't touch the same file.
    std::fs::create_dir_all(repo.path().join("tributary-test")).unwrap();
    let head = repo.commit(&format!("{branch}.md"), "Check Tributary against Bitbucket");
    repo.git(&["push", "--quiet", "origin", &branch]);

    // A pull request opened in Tributary.
    let opened = wait(create_request(
        repo.path(),
        NewRequest {
            branch: branch.clone(),
            base: base.clone(),
            title: "Check Tributary against Bitbucket".into(),
            body: "Opened by Tributary's tests; merged by them too.".into(),
            draft: false,
            reviewers: Vec::new(),
        },
    ))
    .unwrap();
    assert_eq!(opened.forge, Forge::Bitbucket);
    assert_eq!(opened.branch, branch);
    let number = opened.number;
    let pulls = wait(open_requests(repo.path())).unwrap();
    assert!(pulls.iter().any(|pull| pull.number == number), "{pulls:?}");
    let details = wait(request_details(repo.path(), number)).unwrap();
    assert_eq!(details.state, RequestState::Open);
    assert_eq!(
        (details.base.as_str(), details.branch.as_str()),
        (base.as_str(), branch.as_str())
    );
    assert_eq!(details.head_sha.as_deref(), Some(head.as_str()));
    assert_eq!(details.files, Some(1));

    // Fetching it, as the pull request view does.
    let fetched = common::run(
        &repo,
        Action::FetchRequest {
            remote: "origin".into(),
            number,
            forge: Forge::Bitbucket,
            base: base.clone(),
            branch: Some(branch.clone()),
        },
    )
    .unwrap();
    assert_eq!(fetched, format!("Fetched #{number} from origin"));

    // A comment, and a reply in its thread.
    assert_eq!(
        wait(reviews::comment(
            repo.path(),
            number,
            "Looks right.".into(),
            None
        ))
        .unwrap(),
        "Commented"
    );
    let talk = wait(reviews::conversation(repo.path(), number)).unwrap();
    let mine = talk
        .comments
        .iter()
        .find(|comment| comment.body == "Looks right.")
        .expect("the comment");
    assert_eq!(talk.you.as_deref(), Some(mine.author.as_str()));
    wait(reviews::comment(
        repo.path(),
        number,
        "And reads right.".into(),
        mine.thread.clone(),
    ))
    .unwrap();
    let talk = wait(reviews::conversation(repo.path(), number)).unwrap();
    let reply = talk
        .comments
        .iter()
        .find(|comment| comment.body == "And reads right.")
        .expect("the reply");
    assert!(reply.reply);
    assert_eq!(reply.thread, mine.thread);

    // Merged, with a merge commit when the branch allows one, and its branch deleted.
    let method = if talk.merge_methods.contains(&MergeMethod::Merge) {
        MergeMethod::Merge
    } else {
        talk.merge_methods[0]
    };
    let merged = wait(reviews::merge(
        repo.path(),
        number,
        MergeRequestOptions {
            method,
            title: "Merge Tributary's test".into(),
            message: String::new(),
            delete_branch: true,
        },
    ))
    .unwrap();
    println!("{merged}");
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        let state = wait(request_details(repo.path(), number)).unwrap().state;
        if state == RequestState::Merged {
            break;
        }
        assert!(Instant::now() < deadline, "still {state:?}");
        std::thread::sleep(Duration::from_secs(3));
    }

    account::sign_out().unwrap();
    assert!(wait(account::status()).unwrap().account.is_none());
}
