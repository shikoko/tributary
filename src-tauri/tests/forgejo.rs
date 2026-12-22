//! Codeberg and other Forgejo servers. These need a server, so a plain `cargo test` leaves
//! them out: the `codeberg_` ones read a public repository on Codeberg, without signing
//! in (`cargo test --test forgejo -- --ignored codeberg_`); the `server_` ones sign in to
//! a Forgejo server of their own and write to it (see `.github/scripts/forgejo.sh`, and
//! docs/development.md).

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::time::{Duration, Instant};

use common::TempRepo;
use reqwest::Method;
use serde_json::{Value, json};
use tributary_lib::ci;
use tributary_lib::forgejo::account;
use tributary_lib::github::{CheckState, Forge, open_requests};
use tributary_lib::issues::{Tracker, TrackerKind};
use tributary_lib::repo_account::{self, Access, ChosenBy, KnownAccount};
use tributary_lib::requests::{
    Mergeable, NewRequest, RequestChange, RequestState, ReviewState, change_request,
    create_request, request_details,
};
use tributary_lib::reviews::{self, MergeMethod, MergeRequestOptions, ReviewVerdict};

#[path = "forgejo/actions.rs"]
mod actions;
#[path = "forgejo/changing.rs"]
mod changing;
#[path = "forgejo/codeberg.rs"]
mod codeberg;
#[path = "forgejo/lines.rs"]
mod lines;
#[path = "forgejo/server.rs"]
mod server;

use server::Server;

/// The app's work, waited for.
fn wait<T>(work: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(work)
}

/// Every step from a repository someone else set up to merging a pull request, on a server
/// whose name doesn't say it runs Forgejo, signed in to two accounts there: in one test, as
/// each step needs the one before (and the sign-ins git keeps are the same for all).
#[test]
#[ignore = "needs a Forgejo server"]
fn server_from_a_clone_to_merging() {
    let server = Server::from_env();
    common::sign_ins_kept_apart();
    let host = server.host.as_str();
    let name = format!("lantern-{}", std::process::id());
    let web = format!("https://{host}/maya/{name}");

    // maya's repository, with a branch pushed and a pull request opened on the site.
    server.api(
        &server.maya,
        Method::POST,
        "/user/repos",
        json!({ "name": name, "description": "A small game about a lighthouse keeper", "auto_init": true, "default_branch": "main" }),
    );
    server.api(
        &server.maya,
        Method::PUT,
        &format!("/repos/maya/{name}/collaborators/rosa"),
        json!({ "permission": "write" }),
    );
    let mut repo = TempRepo::empty("forgejo-server");
    repo.git(&["clone", "--quiet", &format!("{web}.git"), "."]);
    repo.git(&["switch", "--quiet", "--create", "art/lantern"]);
    repo.commit("LANTERN.md", "Light the lantern");
    // With maya's token for this push only: git keeps nothing yet.
    let header = format!("http.extraHeader=Authorization: token {}", server.maya);
    repo.git(&["-c", &header, "push", "--quiet", "origin", "art/lantern"]);
    let first = server.api(
        &server.maya,
        Method::POST,
        &format!("/repos/maya/{name}/pulls"),
        json!({ "head": "art/lantern", "base": "main", "title": "Light the lantern" }),
    )["number"]
        .as_u64()
        .unwrap();

    // Before signing in: Tributary asks the server what it runs, and shows its pull requests.
    let pulls = wait(open_requests(repo.path())).unwrap();
    assert_eq!(pulls.len(), 1, "{pulls:?}");
    assert_eq!(pulls[0].number, first);
    assert_eq!(pulls[0].forge, Forge::Forgejo);
    assert_eq!(pulls[0].branch, "art/lantern");
    assert_eq!(pulls[0].url, format!("{web}/pulls/{first}"));

    // Signing in: a token the server turns down, then maya's, typed as a web address.
    let refused = wait(account::sign_in(host, "not-a-token")).unwrap_err();
    assert!(
        refused.to_string().contains("didn't accept that token"),
        "{refused}"
    );
    let status = wait(account::status(host, None)).unwrap();
    assert!(status.account.is_none() && !status.token_rejected && status.can_keep_token);
    let you = wait(account::sign_in(
        &format!("https://{}/", host.to_uppercase()),
        &server.maya,
    ))
    .unwrap();
    assert_eq!(
        (you.username.as_str(), you.name.as_deref()),
        ("maya", Some("Maya Chen"))
    );
    let status = wait(account::status(host, None)).unwrap();
    assert_eq!(status.host, host);
    assert_eq!(
        status.account.map(|account| account.username).as_deref(),
        Some("maya")
    );
    assert!(!status.token_rejected);

    // Your repositories, to clone one.
    let repos = wait(account::repositories(host, None)).unwrap();
    let listed = repos
        .iter()
        .find(|listed| listed.name == name)
        .unwrap_or_else(|| {
            panic!(
                "{name} isn't among {:?}",
                repos.iter().map(|r| &r.name).collect::<Vec<_>>()
            )
        });
    assert_eq!(
        (listed.forge.as_str(), listed.owner.as_str()),
        (host, "maya")
    );
    assert_eq!(listed.url, format!("{web}.git"));
    assert_eq!(
        listed.description.as_deref(),
        Some("A small game about a lighthouse keeper")
    );

    // Git pushes with the sign-in it keeps, without asking.
    repo.git(&[
        "switch",
        "--quiet",
        "--create",
        "art/windows",
        "origin/main",
    ]);
    repo.commit("WINDOWS.md", "Light the windows");
    let windows = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["push", "--quiet", "origin", "art/windows"]);

    // A pull request opened in Tributary, asking rosa for a review.
    let opened = wait(create_request(
        repo.path(),
        NewRequest {
            branch: "art/windows".into(),
            base: "main".into(),
            title: "Light the windows".into(),
            body: "So the keeper sees the ships.".into(),
            draft: false,
            reviewers: vec!["@rosa".into()],
        },
    ))
    .unwrap();
    assert_eq!(opened.forge, Forge::Forgejo);
    assert!(!opened.draft);
    let number = opened.number;
    let details = wait(request_details(repo.path(), number)).unwrap();
    assert_eq!(details.state, RequestState::Open);
    assert_eq!(details.title, "Light the windows");
    assert_eq!(details.body, "So the keeper sees the ships.");
    assert_eq!(details.author, "maya");
    assert_eq!(
        (details.base.as_str(), details.branch.as_str()),
        ("main", "art/windows")
    );
    assert_eq!(details.head_sha.as_deref(), Some(windows.as_str()));
    assert_eq!(details.forge, Forge::Forgejo);
    assert!(
        details
            .reviews
            .iter()
            .any(|review| review.author == "rosa" && review.state == ReviewState::Requested),
        "{:?}",
        details.reviews
    );

    // A person's own repository has no teams: the server leaves one out without a word.
    let teams = RequestChange::Reviewers {
        reviewers: vec!["@studio/artists".into()],
    };
    let refused = wait(change_request(repo.path(), number, teams)).unwrap_err();
    assert_eq!(
        refused.to_string(),
        format!("{host} didn't ask artists: check the name.")
    );

    // And one as a draft.
    repo.git(&["switch", "--quiet", "--create", "art/stairs", "origin/main"]);
    repo.commit("STAIRS.md", "Paint the stairs");
    repo.git(&["push", "--quiet", "origin", "art/stairs"]);
    let draft = wait(create_request(
        repo.path(),
        NewRequest {
            branch: "art/stairs".into(),
            base: "main".into(),
            title: "Paint the stairs".into(),
            body: String::new(),
            draft: true,
            reviewers: Vec::new(),
        },
    ))
    .unwrap();
    assert!(draft.draft);
    assert_eq!(
        wait(request_details(repo.path(), draft.number))
            .unwrap()
            .state,
        RequestState::Draft
    );
    let pulls = wait(open_requests(repo.path())).unwrap();
    let mut numbers: Vec<_> = pulls.iter().map(|pull| (pull.number, pull.draft)).collect();
    numbers.sort_unstable();
    assert_eq!(
        numbers,
        [(first, false), (number, false), (draft.number, true)]
    );

    // A check, as Forgejo Actions report one on the pull request's commit.
    server.api(
        &server.maya,
        Method::POST,
        &format!("/repos/maya/{name}/statuses/{windows}"),
        json!({
            "state": "success",
            "context": "Build / test (pull_request)",
            "description": "Successful in 42s",
            "target_url": format!("{web}/actions/runs/1/jobs/0"),
        }),
    );
    let checks = wait(ci::commit_checks(repo.path(), windows.clone())).unwrap();
    assert_eq!(checks.site, host);
    assert!(!checks.can_rerun);
    assert_eq!(checks.checks.len(), 1, "{:?}", checks.checks);
    let check = &checks.checks[0];
    assert_eq!(
        (
            check.name.as_str(),
            check.workflow.as_deref(),
            check.trigger.as_deref()
        ),
        ("test", Some("Build"), Some("on pull request"))
    );
    assert_eq!(check.state, Some(CheckState::Success));
    assert_eq!(
        check.url.as_deref(),
        Some(format!("{web}/actions/runs/1/jobs/0").as_str())
    );
    let states = wait(ci::commit_states(repo.path(), vec![windows.clone()])).unwrap();
    assert_eq!(states.get(&windows), Some(&CheckState::Success));
    let pulls = wait(open_requests(repo.path())).unwrap();
    let badge = pulls.iter().find(|pull| pull.number == number).unwrap();
    assert_eq!(badge.checks, Some(CheckState::Success));

    // maya comments; rosa approves.
    wait(reviews::comment(
        repo.path(),
        number,
        "The windows face the sea.".into(),
        None,
    ))
    .unwrap();
    // rosa signs in beside maya: git goes on using maya's sign-in where nothing else says,
    // and this repository chooses rosa's in its settings.
    assert_eq!(
        wait(account::sign_in(host, &server.rosa)).unwrap().username,
        "rosa"
    );
    let signed_in_as = |user: Option<&str>| {
        wait(account::status(host, user))
            .unwrap()
            .account
            .map(|account| account.username)
    };
    assert_eq!(signed_in_as(None).as_deref(), Some("maya"));
    assert_eq!(signed_in_as(Some("maya")).as_deref(), Some("maya"));
    assert_eq!(signed_in_as(Some("rosa")).as_deref(), Some("rosa"));
    let as_maya = KnownAccount {
        host: host.to_owned(),
        user: "maya".into(),
        login: "maya".into(),
    };
    let as_rosa = KnownAccount {
        host: host.to_owned(),
        user: "rosa".into(),
        login: "rosa".into(),
    };
    let here = repo_account::account(repo.path()).unwrap().unwrap();
    assert_eq!(
        (here.user.as_deref(), here.chosen_by, here.name.as_str()),
        (
            Some("maya"),
            ChosenBy::Default,
            format!("maya/{name}").as_str()
        )
    );
    // Both can push to maya's repository: asked to choose, it takes the owner's.
    let known = [as_rosa.clone(), as_maya.clone()];
    let chosen = wait(repo_account::choose(repo.path(), &known))
        .unwrap()
        .unwrap();
    assert!(chosen.chosen);
    assert_eq!(chosen.account.user.as_deref(), Some("maya"));
    assert!(
        chosen
            .access
            .iter()
            .all(|found| found.access == Access::Push),
        "{:?}",
        chosen.access
    );
    let set = repo_account::set(repo.path(), &as_rosa).unwrap();
    assert_eq!(
        (set.user.as_deref(), set.chosen_by),
        (Some("rosa"), ChosenBy::Repository)
    );
    assert_eq!(
        repo.git(&[
            "config",
            "--get",
            &format!("credential.https://{host}.username")
        ])
        .trim(),
        "rosa"
    );
    wait(reviews::review(
        repo.path(),
        number,
        ReviewVerdict::Approve,
        "Bright enough.".into(),
    ))
    .unwrap();
    let conversation = wait(reviews::conversation(repo.path(), number)).unwrap();
    assert_eq!(conversation.you.as_deref(), Some("rosa"));
    assert!(
        conversation
            .comments
            .iter()
            .any(|comment| comment.author == "maya" && comment.body == "The windows face the sea."),
        "{:?}",
        conversation.comments
    );
    assert!(
        conversation.comments.iter().any(
            |comment| comment.author == "rosa" && comment.review == Some(ReviewState::Approved)
        ),
        "{:?}",
        conversation.comments
    );
    assert!(conversation.merge_methods.contains(&MergeMethod::Merge));
    let details = wait(request_details(repo.path(), number)).unwrap();
    assert!(
        details
            .reviews
            .iter()
            .any(|review| review.author == "rosa" && review.state == ReviewState::Approved),
        "{:?}",
        details.reviews
    );
    assert_eq!(details.checks.len(), 1);

    // maya merges it, once the server has found it can be merged.
    repo_account::set(repo.path(), &as_maya).unwrap();
    let started = Instant::now();
    while wait(request_details(repo.path(), number))
        .unwrap()
        .mergeable
        != Some(Mergeable::Ready)
    {
        assert!(
            started.elapsed() < Duration::from_secs(30),
            "the server never found #{number} can be merged"
        );
        std::thread::sleep(Duration::from_millis(500));
    }
    wait(reviews::merge(
        repo.path(),
        number,
        MergeRequestOptions {
            method: MergeMethod::Merge,
            title: String::new(),
            message: String::new(),
            delete_branch: true,
        },
    ))
    .unwrap();
    assert_eq!(
        wait(request_details(repo.path(), number)).unwrap().state,
        RequestState::Merged
    );
    let (gone, _) = server.ask(
        &server.maya,
        Method::GET,
        &format!("/repos/maya/{name}/branches/art%2Fwindows"),
        None,
    );
    assert_eq!(gone, 404, "the merged branch is still there");

    // Issues: by number, and the open ones assigned to you.
    let issue = server.api(
        &server.maya,
        Method::POST,
        &format!("/repos/maya/{name}/issues"),
        json!({ "title": "The lantern flickers", "assignees": ["maya"] }),
    )["number"]
        .as_u64()
        .unwrap();
    let tracker = Tracker {
        kind: TrackerKind::Forgejo,
        site: String::new(),
        keys: Vec::new(),
    };
    let found = wait(tributary_lib::issues::issues(
        repo.path(),
        &tracker,
        &[format!("#{issue}")],
    ))
    .unwrap();
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].title, "The lantern flickers");
    assert_eq!(found[0].url, format!("{web}/issues/{issue}"));
    assert!(!found[0].done);
    let yours = wait(tributary_lib::issues::my_issues(repo.path(), &tracker)).unwrap();
    assert_eq!(
        yours
            .iter()
            .map(|issue| issue.title.as_str())
            .collect::<Vec<_>>(),
        ["The lantern flickers"]
    );

    // A private repository of maya's, which rosa can't see: its account is chosen as maya's.
    // (Maya is the server's administrator, who can push anywhere, so it's rosa who can't.)
    let sketches = format!("sketches-{}", std::process::id());
    server.api(
        &server.maya,
        Method::POST,
        "/user/repos",
        json!({ "name": sketches, "private": true, "auto_init": true, "default_branch": "main" }),
    );
    let theirs = TempRepo::new("forgejo-sketches");
    let address = format!("https://{host}/maya/{sketches}.git");
    theirs.git(&["remote", "add", "origin", &address]);
    let chosen = wait(repo_account::choose(theirs.path(), &known))
        .unwrap()
        .unwrap();
    assert!(chosen.chosen);
    assert_eq!(
        (chosen.account.user.as_deref(), chosen.account.chosen_by),
        (Some("maya"), ChosenBy::Repository)
    );
    let access: Vec<(&str, Access)> = chosen
        .access
        .iter()
        .map(|found| (found.user.as_str(), found.access))
        .collect();
    assert_eq!(access, [("rosa", Access::None), ("maya", Access::Push)]);
    // Chosen once, it stays chosen.
    let again = wait(repo_account::choose(theirs.path(), &known))
        .unwrap()
        .unwrap();
    assert!(!again.chosen && again.access.is_empty());
    // An address that names an account goes first, and choosing another changes it there.
    let named = format!("https://rosa@{host}/maya/{sketches}.git");
    theirs.git(&["remote", "set-url", "origin", &named]);
    let here = repo_account::account(theirs.path()).unwrap().unwrap();
    assert_eq!(
        (here.user.as_deref(), here.chosen_by),
        (Some("rosa"), ChosenBy::Address)
    );
    repo_account::set(theirs.path(), &as_maya).unwrap();
    assert_eq!(
        theirs.git(&["remote", "get-url", "origin"]).trim(),
        format!("https://maya@{host}/maya/{sketches}.git")
    );
    let repos = wait(account::repositories(host, Some("maya"))).unwrap();
    assert!(repos.iter().any(|repo| repo.name == sketches), "{repos:?}");
    let repos = wait(account::repositories(host, Some("rosa"))).unwrap();
    assert!(!repos.iter().any(|repo| repo.name == sketches), "{repos:?}");

    // Signing out of one account leaves the other; git then uses the one left.
    account::sign_out(host, "maya").unwrap();
    assert_eq!(signed_in_as(Some("maya")), None);
    assert_eq!(signed_in_as(Some("rosa")).as_deref(), Some("rosa"));
    assert_eq!(signed_in_as(None).as_deref(), Some("rosa"));
    account::sign_out(host, "rosa").unwrap();
    let status = wait(account::status(host, None)).unwrap();
    assert!(status.account.is_none() && !status.token_rejected);
}
