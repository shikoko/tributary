//! Resetting, checking out, naming, renaming and deleting branches, and what undoes them.

use super::*;

#[test]
fn hard_reset_moves_the_branch_and_discards_changes() {
    let mut repo = TempRepo::new("reset");
    let first = repo.commit("a.txt", "First");
    repo.commit("a.txt", "Second");
    repo.commit("b.txt", "Third");
    std::fs::write(repo.path().join("a.txt"), "uncommitted").unwrap();
    std::fs::write(repo.path().join("untracked.txt"), "keep me").unwrap();

    let message = run(&repo, Action::ResetHard { id: first.clone() }).unwrap();

    assert_eq!(message, format!("Reset main to {}", &first[..7]));
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), first);
    assert_eq!(repo.git(&["branch", "--show-current"]), "main");
    assert_eq!(
        std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
        "First"
    );
    assert!(!repo.path().join("b.txt").exists());
    assert!(
        repo.path().join("untracked.txt").exists(),
        "untracked files are kept"
    );
}

#[test]
fn soft_reset_keeps_the_changes_staged_backs_up_and_undoes() {
    let mut repo = TempRepo::new("soft-reset");
    let first = repo.commit("a.txt", "First");
    repo.commit("a.txt", "Second");
    let third = repo.commit("b.txt", "Third");
    std::fs::write(repo.path().join("c.txt"), "uncommitted").unwrap();

    let done = outcome(&repo, Action::ResetSoft { id: first.clone() });

    assert_eq!(
        done.message,
        format!("Moved main back to {}; the changes are staged", &first[..7])
    );
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), first);
    // The two commits' changes are staged; what wasn't committed is left alone.
    assert_eq!(
        repo.git(&["diff", "--cached", "--name-only"]),
        "a.txt\nb.txt"
    );
    assert_eq!(
        std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
        "Second"
    );
    assert!(repo.path().join("c.txt").exists());
    assert_eq!(find_backup(&repo, BackupEvent::Reset).id, third);

    // Undone, the branch is back on its last commit, with nothing left staged.
    run(&repo, done.undo.expect("a soft reset can be undone")).unwrap();
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), third);
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "");
}

#[test]
fn says_what_undoes_an_action_from_where_head_was() {
    let mut repo = TempRepo::new("undo");
    with_identity(&repo);
    let first = repo.commit("a.txt", "First");
    repo.commit("a.txt", "Second");
    repo.git(&["branch", "feature", &first]);

    // Back to the branch it was on.
    let checkout = outcome(
        &repo,
        Action::CheckoutBranch {
            name: "feature".into(),
        },
    );
    assert_eq!(
        checkout.undo,
        Some(Action::CheckoutBranch {
            name: "main".into()
        })
    );
    // Back to the commit it was on, and the changes kept, for a commit.
    std::fs::write(repo.path().join("b.txt"), "new").unwrap();
    repo.git(&["add", "b.txt"]);
    let commit = outcome(
        &repo,
        Action::Commit {
            message: "Add b".into(),
            amend: false,
            no_verify: false,
        },
    );
    assert_eq!(commit.undo, Some(Action::ResetSoft { id: first }));
}

#[test]
fn actions_only_accept_full_ids_of_existing_commits() {
    let mut repo = TempRepo::new("invalid-ids");
    repo.commit("a.txt", "First");
    let missing = "0123456789012345678901234567890123456789";
    for id in ["--hard", "HEAD~1", "main", missing] {
        assert!(
            run(&repo, Action::ResetHard { id: id.into() }).is_err(),
            "{id}"
        );
        assert!(
            run(&repo, Action::CheckoutCommit { id: id.into() }).is_err(),
            "{id}"
        );
    }
}

#[test]
fn checks_out_branches_and_commits() {
    let mut repo = TempRepo::new("checkout");
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("a.txt", "Second");

    let message = run(
        &repo,
        Action::CreateBranch {
            name: "feature".into(),
            id: first.clone(),
            checkout: false,
        },
    )
    .unwrap();
    assert_eq!(message, "Created feature");
    assert_eq!(repo.git(&["branch", "--show-current"]), "main");
    assert_eq!(repo.git(&["rev-parse", "feature"]), first);

    run(
        &repo,
        Action::CheckoutBranch {
            name: "feature".into(),
        },
    )
    .unwrap();
    assert_eq!(repo.git(&["branch", "--show-current"]), "feature");
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), first);

    let message = run(&repo, Action::CheckoutCommit { id: second.clone() }).unwrap();
    assert_eq!(
        message,
        format!("Checked out {} (detached HEAD)", &second[..7])
    );
    assert_eq!(repo.git(&["branch", "--show-current"]), "");
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), second);

    let message = run(
        &repo,
        Action::CreateBranch {
            name: " topic ".into(),
            id: first.clone(),
            checkout: true,
        },
    )
    .unwrap();
    assert_eq!(message, "Created and checked out topic");
    assert_eq!(repo.git(&["branch", "--show-current"]), "topic");
}

#[test]
fn rejects_bad_branch_names() {
    let mut repo = TempRepo::new("branch-names");
    let id = repo.commit("a.txt", "First");
    for name in ["", "-x", "has space", "two..dots", "main"] {
        let action = Action::CreateBranch {
            name: name.into(),
            id: id.clone(),
            checkout: false,
        };
        assert!(run(&repo, action).is_err(), "{name:?} should be rejected");
    }
    for name in ["--orphan", "missing"] {
        assert!(run(&repo, Action::CheckoutBranch { name: name.into() }).is_err());
        assert!(run(&repo, Action::CheckoutRemoteBranch { name: name.into() }).is_err());
    }
}

#[test]
fn deletes_and_renames_branches() {
    let mut repo = TempRepo::new("branch-admin");
    repo.commit("a.txt", "first");
    repo.git(&["branch", "merged"]);
    repo.git(&["switch", "--quiet", "--create", "unmerged"]);
    repo.commit("b.txt", "only here");
    repo.git(&["switch", "--quiet", "main"]);

    assert_eq!(
        run(
            &repo,
            Action::DeleteBranch {
                name: "merged".into(),
                force: false
            }
        )
        .unwrap(),
        "Deleted branch merged"
    );
    let refused = run(
        &repo,
        Action::DeleteBranch {
            name: "unmerged".into(),
            force: false,
        },
    )
    .unwrap_err();
    assert!(refused.contains("not fully merged"), "{refused}");
    run(
        &repo,
        Action::DeleteBranch {
            name: "unmerged".into(),
            force: true,
        },
    )
    .unwrap();
    assert!(repo.git(&["branch", "--list", "unmerged"]).is_empty());
    assert!(
        run(
            &repo,
            Action::DeleteBranch {
                name: "main".into(),
                force: true
            }
        )
        .is_err()
    );

    repo.git(&["branch", "old-name"]);
    assert_eq!(
        run(
            &repo,
            Action::RenameBranch {
                name: "old-name".into(),
                new_name: "new-name".into()
            }
        )
        .unwrap(),
        "Renamed old-name to new-name"
    );
    assert!(
        repo.git(&["branch", "--list", "new-name"])
            .contains("new-name")
    );
    assert!(
        run(
            &repo,
            Action::RenameBranch {
                name: "new-name".into(),
                new_name: "main".into()
            }
        )
        .is_err()
    );
    assert!(
        run(
            &repo,
            Action::RenameBranch {
                name: "new-name".into(),
                new_name: "bad name".into()
            }
        )
        .is_err()
    );
}

#[test]
fn deletes_remote_branches_and_fetches_in_the_background() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("delete-remote.git");
    let mut alice = TempRepo::new("delete-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "origin", "main", "main:feature"]);
    run(
        &alice,
        Action::Fetch {
            background: true,
            update_others: false,
        },
    )
    .unwrap();
    assert!(
        !alice
            .git(&["branch", "--remotes", "--list", "origin/feature"])
            .is_empty()
    );

    assert_eq!(
        run(
            &alice,
            Action::DeleteRemoteBranch {
                name: "origin/feature".into()
            }
        )
        .unwrap(),
        "Deleted feature from origin"
    );
    assert!(remote.git(&["branch", "--list", "feature"]).is_empty());
    assert!(
        alice
            .git(&["branch", "--remotes", "--list", "origin/feature"])
            .is_empty()
    );
    assert!(
        run(
            &alice,
            Action::DeleteRemoteBranch {
                name: "origin/missing".into()
            }
        )
        .is_err()
    );
    assert!(
        run(
            &alice,
            Action::DeleteRemoteBranch {
                name: "main".into()
            }
        )
        .is_err()
    );
}
