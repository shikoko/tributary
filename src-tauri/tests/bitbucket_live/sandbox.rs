//! Signing in to the sandbox's Bitbucket account and writing to its repository: from a
//! branch to merging its pull request.

use super::*;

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
    let status = wait(account::status(None)).unwrap();
    assert_eq!(
        status.account.map(|found| found.username),
        Some(you.username.clone())
    );

    // The repository is among yours, and git clones it with the sign-in it keeps.
    let repos = wait(account::repositories(None)).unwrap();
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
    // A pipeline that fails on purpose (merged with the rest, as the repository's main branch
    // doesn't run it). Whether Pipelines is on: its settings say, when the token may read them
    // (that takes admin:repository:bitbucket, which Tributary doesn't ask for); else whether a
    // pipeline starts.
    let pipelines = as_sandbox(
        &sandbox,
        reqwest::Method::GET,
        &format!("/repositories/{}/pipelines_config", sandbox.repo),
        None,
    )
    .map(|config| config["enabled"] == true);
    let file = repo.path().join("bitbucket-pipelines.yml");
    let new_file = pipelines != Some(false)
        && std::fs::read_to_string(&file).ok().as_deref() != Some(TEST_PIPELINE);
    if new_file {
        std::fs::write(&file, TEST_PIPELINE).unwrap();
        repo.git(&["add", "bitbucket-pipelines.yml"]);
    }
    if pipelines == Some(false) {
        println!(
            "Pipelines isn't on for {}: its steps aren't checked.",
            sandbox.repo
        );
    }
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
    assert_eq!(details.files, Some(if new_file { 2 } else { 1 }));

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

    // A task, made on Bitbucket: listed, and ticked off here.
    let task = as_sandbox(
        &sandbox,
        reqwest::Method::POST,
        &format!("/repositories/{}/pullrequests/{number}/tasks", sandbox.repo),
        Some(serde_json::json!({ "content": { "raw": "Check the test's file" } })),
    )
    .expect("a task");
    let task = task["id"].as_u64().unwrap();
    let talk = wait(reviews::conversation(repo.path(), number)).unwrap();
    let listed = talk
        .tasks
        .iter()
        .find(|each| each.id == task)
        .expect("the task");
    assert_eq!(
        (listed.text.as_str(), listed.done),
        ("Check the test's file", false)
    );
    let ticked = wait(reviews::set_task(repo.path(), number, task, true)).unwrap();
    assert!(ticked.done, "{ticked:?}");
    let talk = wait(reviews::conversation(repo.path(), number)).unwrap();
    assert!(talk.tasks.iter().any(|each| each.id == task && each.done));

    // Back to a draft, and ready for review again.
    let drafted = wait(change_request(
        repo.path(),
        number,
        RequestChange::Draft { draft: true },
    ))
    .unwrap();
    assert_eq!(drafted, format!("#{number} is a draft again"));
    assert_eq!(
        wait(request_details(repo.path(), number)).unwrap().state,
        RequestState::Draft
    );
    wait(change_request(
        repo.path(),
        number,
        RequestChange::Draft { draft: false },
    ))
    .unwrap();
    assert_eq!(
        wait(request_details(repo.path(), number)).unwrap().state,
        RequestState::Open
    );

    // You can't review your own.
    if let Some(name) = &you.name {
        let refused = wait(change_request(
            repo.path(),
            number,
            RequestChange::Reviewers {
                reviewers: vec![name.clone()],
            },
        ))
        .unwrap_err();
        assert!(
            refused
                .to_string()
                .contains("not the pull request's author"),
            "{refused}"
        );
    }

    // Team activity counts it, and your forks are listed without trouble.
    let recent = wait(recent_requests(repo.path())).unwrap();
    assert!(
        recent.iter().any(|request| request.number == number),
        "{recent:?}"
    );
    let forks = wait(tributary_lib::bitbucket::forks::forks());
    assert!(forks.signed_in && forks.error.is_none(), "{forks:?}");
    println!("{} forks in your workspaces", forks.forks.len());

    // Its pipeline: drawn once it's done, why it failed, and run again.
    if pipelines != Some(false) {
        pipeline_checks(&sandbox, &repo, &head, &branch, pipelines.is_none());
    }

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

    account::sign_out(&sandbox.email, Some(&you.username)).unwrap();
    assert!(wait(account::status(None)).unwrap().account.is_none());
}
