//! Fetching: a pull request's commits from a fork, fast-forwarding, remote branches,
//! progress, and stopping a slow fetch.

use super::*;

#[test]
fn fetches_a_pull_requests_own_commits_from_a_fork() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("request-remote.git");
    let fork = TempRepo::bare("request-fork.git");
    let mut alice = TempRepo::new("request-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.git(&["remote", "add", "fork", fork.url()]);
    alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "origin", "main"]);
    let bob = TempRepo::clone_of("request-bob", &remote);

    // Alice's branch is on her fork. The site keeps its commits on the remote it goes
    // to, under refs/pull/7/head on GitHub and refs/merge-requests/3/head on GitLab.
    alice.git(&["switch", "--quiet", "-c", "feature"]);
    let head = alice.commit("b.txt", "From the fork");
    alice.git(&["push", "--quiet", "fork", "feature"]);
    alice.git(&["push", "--quiet", "origin", "feature:refs/pull/7/head"]);
    alice.git(&[
        "push",
        "--quiet",
        "origin",
        "feature:refs/merge-requests/3/head",
    ]);
    // The branch it goes into has moved on since Bob last fetched.
    alice.git(&["switch", "--quiet", "main"]);
    let base = alice.commit("c.txt", "On main");
    alice.git(&["push", "--quiet", "origin", "main"]);

    let request = |number, forge, base: &str| Action::FetchRequest {
        remote: "origin".into(),
        number,
        forge,
        base: base.into(),
        branch: None,
    };
    let kept = |bob: &TempRepo| {
        bob.git(&[
            "for-each-ref",
            "--format=%(objectname)",
            "refs/tributary/requests/",
        ])
        .lines()
        .map(str::to_owned)
        .collect::<Vec<_>>()
    };
    assert_eq!(
        run(&bob, request(7, Forge::GitHub, "main")).unwrap(),
        "Fetched #7 from origin"
    );
    bob.git(&["cat-file", "-e", &format!("{head}^{{commit}}")]);
    assert_eq!(bob.git(&["rev-parse", "origin/main"]), base);
    assert_eq!(kept(&bob), vec![head.clone()]);
    // It isn't a branch here: the fork isn't one of Bob's remotes.
    assert_eq!(bob.git(&["branch", "--all", "--list", "*feature*"]), "");

    // Fetching it again keeps only the newest.
    run(&bob, request(7, Forge::GitHub, "main")).unwrap();
    assert_eq!(kept(&bob), vec![head.clone()]);
    assert_eq!(
        run(&bob, request(3, Forge::GitLab, "main")).unwrap(),
        "Fetched !3 from origin"
    );
    assert_eq!(kept(&bob).len(), 2);

    let (message, _) = failure(
        &bob,
        Action::FetchRequest {
            remote: "upstream".into(),
            number: 7,
            forge: Forge::GitHub,
            base: "main".into(),
            branch: None,
        },
    );
    assert_eq!(message, "This repository has no remote called upstream.");
    let (message, _) = failure(&bob, request(7, Forge::GitHub, "--upload-pack=touch"));
    assert_eq!(message, "--upload-pack=touch isn't a branch's name.");
    // One the site doesn't have.
    assert!(run(&bob, request(99, Forge::GitHub, "main")).is_err());
    assert_eq!(kept(&bob).len(), 2);

    // Bitbucket keeps no ref for a pull request: its branch is fetched by name.
    let bitbucket = |branch: Option<&str>| Action::FetchRequest {
        remote: "origin".into(),
        number: 12,
        forge: Forge::Bitbucket,
        base: "main".into(),
        branch: branch.map(Into::into),
    };
    let (message, _) = failure(&bob, bitbucket(None));
    assert_eq!(
        message,
        "Which branch the pull request is from wasn't said."
    );
    let (message, _) = failure(&bob, bitbucket(Some("--upload-pack=touch")));
    assert_eq!(message, "--upload-pack=touch isn't a branch's name.");
    alice.git(&["push", "--quiet", "origin", "feature"]);
    assert_eq!(
        run(&bob, bitbucket(Some("feature"))).unwrap(),
        "Fetched #12 from origin"
    );
    assert_eq!(kept(&bob).len(), 3);
    assert!(kept(&bob).contains(&head));
}

#[test]
fn fetch_latest_only_fast_forwards() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("latest-remote.git");
    let mut alice = TempRepo::new("latest-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    let push = || Action::Push {
        force: false,
        no_verify: false,
        overwrite: false,
    };
    run(&alice, push()).unwrap();
    let mut bob = TempRepo::clone_of("latest-bob", &remote);
    bob.git(&["config", "user.name", "Bob"]);
    bob.git(&["config", "user.email", "bob@example.com"]);

    // Nothing new: fetched, and nothing moves.
    assert_eq!(
        run(
            &bob,
            Action::FetchLatest {
                update_others: false
            }
        )
        .unwrap(),
        "Fetched: main is up to date"
    );

    // Behind only: moved forward.
    let second = alice.commit("b.txt", "Second");
    run(&alice, push()).unwrap();
    assert_eq!(
        run(
            &bob,
            Action::FetchLatest {
                update_others: false
            }
        )
        .unwrap(),
        "Brought main up to date"
    );
    assert_eq!(bob.git(&["rev-parse", "main"]), second);

    // Both sides have commits: fetched, but main is left for a pull (never a merge).
    let own = bob.commit("bob.txt", "From Bob");
    let third = alice.commit("c.txt", "Third");
    run(&alice, push()).unwrap();
    assert!(
        run(
            &bob,
            Action::FetchLatest {
                update_others: false
            }
        )
        .unwrap()
        .contains("has commits of its own")
    );
    assert_eq!(bob.git(&["rev-parse", "main"]), own);
    assert_eq!(bob.git(&["rev-parse", "origin/main"]), third);

    // Behind, with a change of its own in the way: git refuses, and nothing changes.
    bob.git(&["reset", "--quiet", "--hard", "origin/main"]);
    alice.commit("c.txt", "Fourth");
    run(&alice, push()).unwrap();
    std::fs::write(bob.path().join("c.txt"), "Bob's unsaved work\n").unwrap();
    assert!(
        run(
            &bob,
            Action::FetchLatest {
                update_others: false
            }
        )
        .is_err()
    );
    assert_eq!(bob.git(&["rev-parse", "main"]), third);
    assert_eq!(
        std::fs::read_to_string(bob.path().join("c.txt")).unwrap(),
        "Bob's unsaved work\n"
    );
}

#[test]
fn a_branch_renamed_on_the_remote_goes_with_its_new_name_again() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("renamed-remote.git");
    let mut alice = TempRepo::new("renamed-alice");
    alice.git(&["branch", "--move", "main", "master"]);
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "--set-upstream", "origin", "master"]);
    remote.git(&["symbolic-ref", "HEAD", "refs/heads/master"]);

    // master is renamed to main on the remote, which makes it its main branch.
    remote.git(&["branch", "--move", "master", "main"]);
    remote.git(&["symbolic-ref", "HEAD", "refs/heads/main"]);
    alice.git(&["fetch", "--quiet", "--prune", "origin"]);
    let error = run(&alice, Action::Pull).unwrap_err().to_string();
    assert!(error.contains("no such ref was fetched"), "{error}");

    // The likely one is origin/main, as the remote says its main branch is now.
    let choices = actions::upstream_choices(alice.path(), "master").unwrap();
    assert_eq!(choices.remote, "origin");
    assert_eq!(choices.gone, "origin/master");
    assert_eq!(choices.default_branch.as_deref(), Some("origin/main"));
    assert_eq!(choices.suggested.as_deref(), Some("origin/main"));
    assert_eq!(choices.branches[0].name, "origin/main");
    assert_eq!(choices.branches[0].summary, "First");

    // Going with it, renamed to match: pulling works again.
    let set = Action::SetUpstream {
        branch: "master".into(),
        upstream: Some("origin/main".into()),
        rename_to: Some("main".into()),
    };
    assert_eq!(
        run(&alice, set).unwrap(),
        "Renamed master to main, which now goes with origin/main"
    );
    assert_eq!(alice.git(&["branch", "--show-current"]), "main");
    assert_eq!(
        alice.git(&["config", "branch.main.merge"]),
        "refs/heads/main"
    );
    remote.git(&["branch", "--quiet", "side", "main"]);
    run(&alice, Action::Pull).unwrap();

    // Going with none.
    let unset = Action::SetUpstream {
        branch: "main".into(),
        upstream: None,
        rename_to: None,
    };
    assert_eq!(
        run(&alice, unset).unwrap(),
        "main no longer goes with a remote branch"
    );
    assert_eq!(
        alice.git(&["config", "--default", "", "branch.main.merge"]),
        ""
    );
}

#[test]
fn checks_out_remote_branches_as_tracking_branches() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("tracking-remote.git");
    let mut alice = TempRepo::new("tracking-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "origin", "main"]);
    alice.git(&["switch", "--quiet", "--create", "feature"]);
    let feature = alice.commit("b.txt", "Feature");
    alice.git(&["push", "--quiet", "origin", "feature"]);

    let bob = TempRepo::clone_of("tracking-bob", &remote);
    let message = run(
        &bob,
        Action::CheckoutRemoteBranch {
            name: "origin/feature".into(),
        },
    )
    .unwrap();
    assert_eq!(message, "Checked out feature, tracking origin/feature");
    assert_eq!(bob.git(&["branch", "--show-current"]), "feature");
    assert_eq!(bob.git(&["rev-parse", "HEAD"]), feature);
    assert_eq!(
        bob.git(&["rev-parse", "--abbrev-ref", "feature@{upstream}"]),
        "origin/feature"
    );

    // Behind: checking out origin/feature again brings feature up to date.
    let newer = alice.commit("c.txt", "More feature");
    alice.git(&["push", "--quiet", "origin", "feature"]);
    bob.git(&["fetch", "--quiet", "origin"]);
    bob.git(&["switch", "--quiet", "main"]);
    let message = run(
        &bob,
        Action::CheckoutRemoteBranch {
            name: "origin/feature".into(),
        },
    );
    assert_eq!(
        message.as_deref(),
        Ok("Checked out feature and brought it up to date with origin/feature (1 commit)")
    );
    assert_eq!(bob.git(&["branch", "--show-current"]), "feature");
    assert_eq!(bob.git(&["rev-parse", "HEAD"]), newer);

    // Already checked out and behind: a fast-forward, like pulling without fetching.
    let newest = alice.commit("d.txt", "Even more");
    alice.git(&["push", "--quiet", "origin", "feature"]);
    bob.git(&["fetch", "--quiet", "origin"]);
    assert!(
        run(
            &bob,
            Action::CheckoutRemoteBranch {
                name: "origin/feature".into()
            }
        )
        .is_ok()
    );
    assert_eq!(bob.git(&["rev-parse", "HEAD"]), newest);

    // Both changed: checked out, but left as it is.
    let mut bob = bob;
    let mine = bob.commit("bob.txt", "Bob's own");
    alice.commit("e.txt", "Alice's own");
    alice.git(&["push", "--quiet", "origin", "feature"]);
    bob.git(&["fetch", "--quiet", "origin"]);
    bob.git(&["switch", "--quiet", "main"]);
    let message = run(
        &bob,
        Action::CheckoutRemoteBranch {
            name: "origin/feature".into(),
        },
    )
    .unwrap_or_default();
    assert!(message.contains("both changed"), "{message}");
    assert_eq!(bob.git(&["rev-parse", "HEAD"]), mine);
}

#[test]
fn reports_progress_and_remembers_upstreams() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("progress-remote.git");
    let mut alice = TempRepo::new("progress-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    for i in 0..30 {
        alice.commit(&format!("file{i}.txt"), &format!("Commit {i}"));
    }
    let phases = std::cell::RefCell::new(Vec::new());
    actions::run_with_progress(
        alice.path(),
        Action::Push {
            force: false,
            no_verify: false,
            overwrite: false,
        },
        &|progress| phases.borrow_mut().push(progress.phase),
    )
    .unwrap();
    assert_eq!(
        phases.borrow().first().map(String::as_str),
        Some("Connecting")
    );

    let snapshot = repo::load(alice.path(), 100, false).unwrap();
    let main = snapshot.commits[0]
        .refs
        .iter()
        .find(|r| r.name == "main")
        .unwrap();
    assert_eq!(main.upstream.as_deref(), Some("origin/main"));
}

#[cfg(unix)]
#[test]
fn cancels_a_slow_fetch() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("slow-remote.git");
    let mut alice = TempRepo::new("slow-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "origin", "main"]);
    // Make the remote take a long time to answer.
    alice.git(&[
        "config",
        "remote.origin.uploadpack",
        "sleep 20; git-upload-pack",
    ]);

    let path = alice.path().to_owned();
    let repo = path.clone();
    let started = std::time::Instant::now();
    let fetch = std::thread::spawn(move || {
        actions::run(
            &path,
            Action::Fetch {
                background: false,
                update_others: false,
            },
        )
    });
    std::thread::sleep(std::time::Duration::from_millis(500));
    assert!(git::cancel(Some(&repo)), "a fetch was running");
    let result = fetch.join().unwrap();
    assert!(
        matches!(result, Err(tributary_lib::error::Error::Cancelled)),
        "{result:?}"
    );
    assert!(
        started.elapsed().as_secs() < 5,
        "cancelling doesn't wait for the remote"
    );
    assert!(!git::cancel(Some(&repo)), "nothing left to cancel");
}
