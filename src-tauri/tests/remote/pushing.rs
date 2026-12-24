//! Pushing, fetching and pulling, syncing, force pushes, and what a push reports.

use super::*;

#[test]
fn pushes_fetches_and_pulls() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("remote.git");
    let mut alice = TempRepo::new("alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    let first = alice.commit("a.txt", "First");

    // The first push sets the upstream.
    assert_eq!(
        run(
            &alice,
            Action::Push {
                force: false,
                no_verify: false,
                overwrite: false,
            }
        )
        .unwrap(),
        "Pushed main to origin"
    );
    assert_eq!(remote.git(&["rev-parse", "main"]), first);
    assert_eq!(
        alice.git(&["rev-parse", "--abbrev-ref", "main@{upstream}"]),
        "origin/main"
    );
    let snapshot = repo::load(alice.path(), 100, false).unwrap();
    let upstream = snapshot.upstream.unwrap();
    assert_eq!(upstream.name, "origin/main");
    assert_eq!(upstream.commit.as_deref(), Some(first.as_str()));
    assert_eq!(snapshot.remotes, vec!["origin".to_owned()]);

    let bob = TempRepo::clone_of("bob", &remote);
    let second = alice.commit("b.txt", "Second");
    alice.commit("c.txt", "Third");
    // The push reports the files its commits changed, not ones pushed before.
    let pushed = outcome(
        &alice,
        Action::Push {
            force: false,
            no_verify: false,
            overwrite: false,
        },
    );
    assert_eq!(pushed.pushed_files, vec!["b.txt", "c.txt"]);
    alice.git(&["reset", "--quiet", "--hard", "HEAD~1"]);
    run(
        &alice,
        Action::Push {
            force: true,
            no_verify: false,
            overwrite: false,
        },
    )
    .unwrap();
    assert_eq!(remote.git(&["rev-parse", "main"]), second);

    run(
        &bob,
        Action::Fetch {
            background: false,
            update_others: false,
        },
    )
    .unwrap();
    assert_eq!(bob.git(&["rev-parse", "origin/main"]), second);
    assert_eq!(
        bob.git(&["rev-parse", "main"]),
        first,
        "fetch leaves main alone"
    );
    assert_eq!(run(&bob, Action::Pull).unwrap(), "Pulled main");
    assert_eq!(bob.git(&["rev-parse", "main"]), second);

    // Both sides commit: the branches diverge, and pulling still works.
    let mut bob = bob;
    bob.git(&["config", "user.name", "Bob"]);
    bob.git(&["config", "user.email", "bob@example.com"]);
    let from_bob = bob.commit("bob.txt", "From Bob");
    let from_alice = alice.commit("alice.txt", "From Alice");
    run(
        &alice,
        Action::Push {
            force: false,
            no_verify: false,
            overwrite: false,
        },
    )
    .unwrap();
    run(&bob, Action::Pull).unwrap();
    for id in [&from_bob, &from_alice] {
        bob.git(&["merge-base", "--is-ancestor", id, "main"]);
    }
}

#[test]
fn syncs_by_pulling_then_pushing_and_stops_for_a_rewritten_branch() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("sync-remote.git");
    let mut alice = TempRepo::new("sync-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    let push = || Action::Push {
        force: false,
        no_verify: false,
        overwrite: false,
    };
    run(&alice, push()).unwrap();
    let mut bob = TempRepo::clone_of("sync-bob", &remote);
    bob.git(&["config", "user.name", "Bob"]);
    bob.git(&["config", "user.email", "bob@example.com"]);

    assert_eq!(
        run(&bob, Action::Sync).unwrap(),
        "main was already in sync with origin/main"
    );

    // Both sides have a commit: Alice's is pulled (merged), then Bob's and the merge pushed.
    let hers = alice.commit("b.txt", "From Alice");
    run(&alice, push()).unwrap();
    let his = bob.commit("bob.txt", "From Bob");
    assert_eq!(
        run(&bob, Action::Sync).unwrap(),
        "Synced main: pulled 1 commit, then pushed 2 commits"
    );
    assert_eq!(
        remote.git(&["rev-parse", "main"]),
        bob.git(&["rev-parse", "main"])
    );
    remote.git(&["merge-base", "--is-ancestor", &hers, "main"]);
    remote.git(&["merge-base", "--is-ancestor", &his, "main"]);

    // Amended after it was pushed: the remote branch has the old version, and pulling would
    // bring it back. It stops, asking for a force push, and nothing moves.
    bob.commit("bob.txt", "Tidy");
    run(&bob, Action::Sync).unwrap();
    bob.git(&["commit", "--quiet", "--amend", "-m", "Tidy, amended"]);
    let amended = bob.git(&["rev-parse", "main"]);
    let pushed = remote.git(&["rev-parse", "main"]);
    let (error, kind) = failure(&bob, Action::Sync);
    assert_eq!(kind, Some(ErrorKind::Rewritten), "{error}");
    assert_eq!(bob.git(&["rev-parse", "main"]), amended);
    assert_eq!(remote.git(&["rev-parse", "main"]), pushed);
}

#[test]
fn syncs_by_rebasing_when_git_only_fast_forwards() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("sync-ff-remote.git");
    let mut alice = TempRepo::new("sync-ff-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    let push = || Action::Push {
        force: false,
        no_verify: false,
        overwrite: false,
    };
    run(&alice, push()).unwrap();
    let mut bob = TempRepo::clone_of("sync-ff-bob", &remote);
    bob.git(&["config", "user.name", "Bob"]);
    bob.git(&["config", "user.email", "bob@example.com"]);
    // Pulls only fast-forward here: git refuses to pull a branch with commits of its own.
    bob.git(&["config", "pull.ff", "only"]);

    let hers = alice.commit("b.txt", "From Alice");
    run(&alice, push()).unwrap();
    bob.commit("bob.txt", "From Bob");
    assert_eq!(
        run(&bob, Action::Sync).unwrap(),
        "Synced main: pulled 1 commit, then pushed 1 commit"
    );
    // Bob's commit went on top of Alice's, without a merge commit, and was pushed.
    assert_eq!(bob.git(&["rev-parse", "main~1"]), hers);
    assert_eq!(bob.git(&["log", "-1", "--format=%s"]), "From Bob");
    assert_eq!(bob.git(&["rev-list", "--merges", "--count", "main"]), "0");
    assert_eq!(
        remote.git(&["rev-parse", "main"]),
        bob.git(&["rev-parse", "main"])
    );
}

#[test]
fn a_safe_force_push_stops_for_someone_elses_commits_and_overwrite_replaces_them() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("overwrite-remote.git");
    let mut alice = TempRepo::new("overwrite-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    let push = |force, overwrite| Action::Push {
        force,
        no_verify: false,
        overwrite,
    };
    run(&alice, push(false, false)).unwrap();
    let bob = TempRepo::clone_of("overwrite-bob", &remote);
    let bobs = |message: &str| {
        bob.git(&[
            "commit",
            "--quiet",
            "--allow-empty",
            "--author=Bob <bob@example.com>",
            "-m",
            message,
        ]);
        bob.git(&["push", "--quiet", "origin", "main"]);
        bob.git(&["rev-parse", "HEAD"])
    };

    // Alice rewrites her branch, and Bob pushes to it before she fetches.
    alice.git(&["commit", "--quiet", "--amend", "-m", "First, reworded"]);
    let mine = alice.git(&["rev-parse", "HEAD"]);
    let seen = alice.git(&["rev-parse", "origin/main"]);
    let his = bobs("From Bob");

    // A safe force push stops, and fetches what he pushed, to be seen.
    let error = run(&alice, push(true, false)).unwrap_err().to_string();
    assert!(error.contains("(stale info)"), "{error}");
    assert_eq!(remote.git(&["rev-parse", "main"]), his);
    assert_eq!(alice.git(&["rev-parse", "origin/main"]), his);
    let unseen = actions::unseen_commits(alice.path(), "origin/main", Some(seen.as_str())).unwrap();
    assert_eq!(unseen.count, 1);
    assert_eq!(unseen.commits[0].id, his);
    assert_eq!(unseen.commits[0].summary, "From Bob");
    assert_eq!(unseen.commits[0].author, "Bob");
    // Without `since`, the old version of Alice's own commit is there too.
    let all = actions::unseen_commits(alice.path(), "origin/main", None).unwrap();
    assert_eq!(all.count, 2);

    // Bob pushes again; replacing everything replaces that too, keeping a backup of it.
    let again = bobs("From Bob, again");
    assert_eq!(
        run(&alice, push(true, true)).unwrap(),
        "Force pushed main to origin"
    );
    assert_eq!(remote.git(&["rev-parse", "main"]), mine);
    let backups = actions::backups(alice.path()).unwrap();
    assert!(
        backups.iter().any(|backup| backup.id == again),
        "no backup of what was replaced: {backups:?}"
    );
}

#[test]
fn force_push_replaces_the_remote_branch() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("force-remote.git");
    let mut alice = TempRepo::new("force-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    alice.commit("a.txt", "Second");
    run(
        &alice,
        Action::Push {
            force: false,
            no_verify: false,
            overwrite: false,
        },
    )
    .unwrap();

    // Rewrite history: replace "Second" with something else.
    alice.git(&["reset", "--quiet", "--hard", "HEAD~1"]);
    let rewritten = alice.commit("a.txt", "Second, rewritten");
    assert!(
        run(
            &alice,
            Action::Push {
                force: false,
                no_verify: false,
                overwrite: false,
            }
        )
        .is_err(),
        "a normal push is refused"
    );

    assert_eq!(
        run(
            &alice,
            Action::Push {
                force: true,
                no_verify: false,
                overwrite: false,
            }
        )
        .unwrap(),
        "Force pushed main to origin"
    );
    assert_eq!(remote.git(&["rev-parse", "main"]), rewritten);
}

#[cfg(unix)]
#[test]
fn passes_on_the_pull_request_link_the_remote_suggests() {
    use std::os::unix::fs::PermissionsExt;
    let _turn = remote_turn();
    let remote = TempRepo::bare("pr-remote.git");
    let hook = remote.path().join("hooks/post-receive");
    std::fs::write(
        &hook,
        "#!/bin/sh\necho 'Create a pull request for feature by visiting:'\necho '     https://github.com/owner/repo/pull/new/feature'\n",
    )
    .unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    let mut repo = TempRepo::new("pr");
    repo.git(&["remote", "add", "origin", remote.url()]);
    repo.commit("a.txt", "First");
    repo.git(&["switch", "--quiet", "--create", "feature"]);

    let outcome = actions::run_with_progress(
        repo.path(),
        Action::Push {
            force: false,
            no_verify: false,
            overwrite: false,
        },
        &|_| {},
    )
    .unwrap();
    assert_eq!(
        outcome.pull_request.as_deref(),
        Some("https://github.com/owner/repo/pull/new/feature")
    );
}

/// A pre-push hook's report reaches the error even when its lines look like git's counts
/// ("lint: 2 problems"), on standard output and standard error alike.
#[cfg(unix)]
#[test]
fn keeps_what_a_push_hook_reports() {
    use std::os::unix::fs::PermissionsExt;
    use tributary_lib::error::Stopped;
    let _turn = remote_turn();
    let remote = TempRepo::bare("hooked.git");
    let mut repo = TempRepo::new("hooked");
    repo.git(&["remote", "add", "origin", remote.url()]);
    repo.commit("a.txt", "First");
    let hook = repo.path().join(".git/hooks/pre-push");
    std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
    std::fs::write(
        &hook,
        "#!/bin/sh\necho 'lint: 2 problems in a.txt'\necho 'Tests: 3 failed' >&2\nexit 1\n",
    )
    .unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();

    let (_, kind) = failure(
        &repo,
        Action::Push {
            force: false,
            no_verify: false,
            overwrite: false,
        },
    );
    let Some(ErrorKind::HookFailed {
        hook,
        stopped,
        output,
    }) = kind
    else {
        panic!("{kind:?}");
    };
    assert_eq!((hook.as_str(), stopped), ("pre-push", Stopped::Push));
    assert!(output.contains("lint: 2 problems in a.txt"), "{output}");
    assert!(output.contains("Tests: 3 failed"), "{output}");
}
