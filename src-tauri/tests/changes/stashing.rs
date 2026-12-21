//! Stashing: applying, popping and dropping stashes, putting changes back after a retry, and
//! stashing only some files.

use super::*;

#[test]
fn stashes_apply_pop_and_drop() {
    let mut repo = TempRepo::new("stash-actions");
    repo.commit("a.txt", "committed");
    std::fs::write(repo.path().join("a.txt"), "changed").unwrap();

    let message = run(
        &repo,
        Action::StashPush {
            message: Some("Half done".into()),
            include_untracked: false,
            paths: vec![],
        },
    )
    .unwrap();
    assert_eq!(message, "Stashed your changes as stash@{0}");
    assert_eq!(read(&repo, "a.txt"), "committed");
    assert!(repo.git(&["stash", "list"]).contains("Half done"));
    let nothing = run(
        &repo,
        Action::StashPush {
            message: None,
            include_untracked: false,
            paths: vec![],
        },
    )
    .unwrap_err();
    assert!(nothing.contains("no changes"), "{nothing}");

    let id = repo.git(&["rev-parse", "stash@{0}"]);
    run(
        &repo,
        Action::StashApply {
            index: 0,
            id: id.clone(),
        },
    )
    .unwrap();
    assert_eq!(read(&repo, "a.txt"), "changed");
    assert_eq!(stash_count(&repo), 1, "apply keeps the stash");

    repo.git(&["checkout", "--", "a.txt"]);
    run(
        &repo,
        Action::StashPop {
            index: 0,
            id: id.clone(),
        },
    )
    .unwrap();
    assert_eq!(read(&repo, "a.txt"), "changed");
    assert_eq!(stash_count(&repo), 0, "pop removes the stash");

    run(
        &repo,
        Action::StashPush {
            message: None,
            include_untracked: false,
            paths: vec![],
        },
    )
    .unwrap();
    let wrong = "0123456789012345678901234567890123456789".to_owned();
    assert!(
        run(
            &repo,
            Action::StashDrop {
                index: 0,
                id: wrong
            }
        )
        .is_err()
    );
    let id = repo.git(&["rev-parse", "stash@{0}"]);
    run(&repo, Action::StashDrop { index: 0, id }).unwrap();
    assert_eq!(stash_count(&repo), 0);
}

#[test]
fn stash_and_retry_puts_changes_back() {
    let mut repo = TempRepo::new("stash-retry");
    repo.commit("a.txt", "one\ntwo\nthree\nfour\nfive\n");
    repo.git(&["branch", "old"]);
    repo.commit("a.txt", "ONE\ntwo\nthree\nfour\nfive\n");
    // An uncommitted edit to a file that differs between the branches.
    std::fs::write(repo.path().join("a.txt"), "ONE\ntwo\nthree\nfour\nFIVE\n").unwrap();

    let refused = run(&repo, Action::CheckoutBranch { name: "old".into() }).unwrap_err();
    assert!(refused.contains("would be overwritten"), "{refused}");

    let message = run(
        &repo,
        Action::StashAndRetry {
            action: Box::new(Action::CheckoutBranch { name: "old".into() }),
            include_untracked: false,
        },
    )
    .unwrap();
    assert_eq!(message, "Checked out old, and put your changes back");
    assert_eq!(repo.git(&["branch", "--show-current"]), "old");
    assert_eq!(read(&repo, "a.txt"), "one\ntwo\nthree\nfour\nFIVE\n");
    assert_eq!(stash_count(&repo), 0);
}

#[test]
fn stash_and_retry_keeps_the_stash_when_changes_conflict() {
    let mut repo = TempRepo::new("stash-retry-conflict");
    repo.commit("a.txt", "one");
    repo.git(&["branch", "old"]);
    repo.commit("a.txt", "two");
    std::fs::write(repo.path().join("a.txt"), "three").unwrap();

    let error = run(
        &repo,
        Action::StashAndRetry {
            action: Box::new(Action::CheckoutBranch { name: "old".into() }),
            include_untracked: false,
        },
    )
    .unwrap_err();
    assert!(error.contains("stash@{0}"), "{error}");
    assert_eq!(repo.git(&["branch", "--show-current"]), "old");
    assert_eq!(stash_count(&repo), 1, "the changes are still saved");
}

#[test]
fn stashes_only_the_chosen_files() {
    let mut repo = TempRepo::new("stash-files");
    repo.commit("a.txt", "a");
    repo.commit("b.txt", "b");
    std::fs::write(repo.path().join("a.txt"), "a edited").unwrap();
    std::fs::write(repo.path().join("b.txt"), "b edited").unwrap();
    assert_eq!(
        run(
            &repo,
            Action::StashPush {
                message: None,
                include_untracked: false,
                paths: vec!["a.txt".into()],
            },
        )
        .unwrap(),
        "Stashed a.txt as stash@{0}"
    );
    assert_eq!(read(&repo, "a.txt"), "a");
    assert_eq!(read(&repo, "b.txt"), "b edited");
}
