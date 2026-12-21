//! Editing a commit's contents, and splitting one in two.

use super::*;

#[test]
fn edits_a_commits_contents_then_makes_the_later_ones_again() {
    let mut repo = TempRepo::new("edit-contents");
    with_identity(&repo);
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("b.txt", "Second");
    let third = repo.commit("c.txt", "Third");
    // A branch built on main's last commit, moved along when it's made again.
    repo.git(&["branch", "stacked"]);
    // Not committed, staged or new: put aside while editing, and put back after.
    std::fs::write(repo.path().join("a.txt"), "still working on it").unwrap();
    repo.git(&["add", "a.txt"]);
    std::fs::write(repo.path().join("draft.txt"), "a new file").unwrap();
    let save = |message: &str| Action::SaveEditedCommit {
        message: message.into(),
        no_verify: false,
        branch: "main".into(),
        tip: third.clone(),
    };

    let refused = run(&repo, Action::EditContents { id: first.clone() });
    assert!(refused.unwrap_err().contains("first commit"));

    // Stopped on its parent, with its changes staged.
    let message = run(&repo, Action::EditContents { id: second.clone() }).unwrap();
    assert_eq!(message, format!("Editing {} Second", &second[..7]));
    assert_eq!(head(&repo), first);
    // Only its own changes are there.
    assert_eq!(repo.git(&["status", "--porcelain"]), "A  b.txt");
    assert_eq!(stash_count(&repo), 1);
    let operation = repo::load(repo.path(), 100, false)
        .unwrap()
        .operation
        .unwrap();
    assert_eq!(operation.kind, OperationKind::Rebase);
    assert_eq!(operation.branch.as_deref(), Some("main"));
    let editing = operation.editing.expect("a commit being edited");
    assert_eq!(editing.id, second);
    assert_eq!(editing.message, "Second");
    assert_eq!(editing.author_name, "Test Author");
    assert_eq!(editing.tip, third);
    assert_eq!(editing.later, vec![third.clone()]);

    repo.git(&["reset", "--quiet"]);
    let nothing = run(&repo, save("Second"));
    assert!(nothing.unwrap_err().contains("Nothing is staged"));

    // Changed and added to, with a file left out of it.
    std::fs::write(repo.path().join("b.txt"), "b, changed").unwrap();
    std::fs::write(repo.path().join("new.txt"), "new").unwrap();
    std::fs::write(repo.path().join("notes.txt"), "left out").unwrap();
    repo.git(&["add", "b.txt", "new.txt"]);
    let done = outcome(&repo, save("Second, with more\n\nAnd a description."));
    assert_eq!(
        done.message,
        "Saved the edited commit: Second, with more, and moved stacked along"
    );
    assert_eq!(
        repo.git(&["log", "--format=%s", "main"]),
        "Third\nSecond, with more\nFirst"
    );
    assert_eq!(done.commit, Some(repo.git(&["rev-parse", "HEAD~1"])));
    assert_eq!(repo.git(&["show", "HEAD~1:b.txt"]), "b, changed");
    assert_eq!(repo.git(&["show", "HEAD~1:new.txt"]), "new");
    assert_eq!(
        repo.git(&["log", "-1", "--format=%B", "HEAD~1"]),
        "Second, with more\n\nAnd a description."
    );
    // Its author and date are as they were.
    let author = |id: &str| repo.git(&["log", "-1", "--format=%an %ae %ad", "--date=raw", id]);
    assert_eq!(author("HEAD~1"), author(&second));
    assert_eq!(repo.git(&["rev-parse", "stacked"]), head(&repo));
    // What wasn't committed is back, and what was left out of it stays uncommitted.
    assert_eq!(read(&repo, "a.txt"), "still working on it");
    let as_before = "M  a.txt\n?? draft.txt\n?? notes.txt";
    assert_eq!(repo.git(&["status", "--porcelain"]), as_before);
    assert_eq!(stash_count(&repo), 0);
    assert!(
        repo::load(repo.path(), 100, false)
            .unwrap()
            .operation
            .is_none()
    );

    // Undone, the branch is back where it was, the changes still not committed.
    let undo = run(&repo, done.undo.expect("saving can be undone")).unwrap();
    assert_eq!(undo, format!("Moved main back to {}", &third[..7]));
    assert_eq!(head(&repo), third);
    assert_eq!(repo.git(&["status", "--porcelain"]), as_before);

    // The newest commit, given up: back as it was, with what was put aside, and what
    // changed while editing is gone.
    run(&repo, Action::EditContents { id: third.clone() }).unwrap();
    assert_eq!(head(&repo), second);
    assert_eq!(repo.git(&["status", "--porcelain"]), "A  c.txt");
    std::fs::write(repo.path().join("c.txt"), "changed while editing").unwrap();
    let stopped = run(&repo, Action::AbortOperation).unwrap();
    assert_eq!(stopped, "Stopped editing: the commit is as it was");
    assert_eq!(head(&repo), third);
    assert_eq!(read(&repo, "c.txt"), "Third");
    assert_eq!(repo.git(&["status", "--porcelain"]), as_before);
    assert_eq!(stash_count(&repo), 0);
}

#[test]
fn puts_changes_back_after_an_edited_commits_conflicts() {
    let mut repo = TempRepo::new("edit-contents-conflict");
    with_identity(&repo);
    repo.commit("a.txt", "First");
    let second = repo.commit("b.txt", "Second");
    // Changes the line the edit changes too.
    std::fs::write(repo.path().join("b.txt"), "b, as the third has it").unwrap();
    repo.git(&["add", "b.txt"]);
    repo.git(&["commit", "--quiet", "-m", "Third"]);
    let third = head(&repo);
    std::fs::write(repo.path().join("draft.txt"), "not committed").unwrap();

    run(&repo, Action::EditContents { id: second.clone() }).unwrap();
    std::fs::write(repo.path().join("b.txt"), "b, as edited").unwrap();
    std::fs::write(repo.path().join("left-out.txt"), "left out").unwrap();
    repo.git(&["add", "b.txt"]);
    let stopped = run(
        &repo,
        Action::SaveEditedCommit {
            message: "Second".into(),
            no_verify: false,
            branch: "main".into(),
            tip: third.clone(),
        },
    )
    .unwrap_err();
    assert!(
        stopped.contains("put aside in the stash list until it's done"),
        "{stopped}"
    );
    // Put aside while the conflict is resolved, and back once it's finished.
    assert_eq!(stash_count(&repo), 2);
    std::fs::write(repo.path().join("b.txt"), "b, both").unwrap();
    repo.git(&["add", "b.txt"]);
    let done = run(&repo, Action::ContinueOperation).unwrap();
    assert_eq!(done, "Finished the rebase");
    assert_eq!(
        repo.git(&["log", "--format=%s", "main"]),
        "Third\nSecond\nFirst"
    );
    assert_eq!(repo.git(&["show", "HEAD~1:b.txt"]), "b, as edited");
    assert_eq!(read(&repo, "b.txt"), "b, both");
    assert_eq!(
        repo.git(&["status", "--porcelain"]),
        "?? draft.txt\n?? left-out.txt"
    );
    assert_eq!(stash_count(&repo), 0);
}

#[test]
fn splits_a_commit_in_two() {
    let mut repo = TempRepo::new("split");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    std::fs::write(repo.path().join("code.cpp"), "code").unwrap();
    std::fs::write(repo.path().join("art.png"), "art").unwrap();
    std::fs::write(repo.path().join("a.txt"), "changed").unwrap();
    repo.git(&["add", "-A"]);
    repo.git(&["commit", "--quiet", "-m", "Code and art"]);
    let target = head(&repo);
    repo.commit("later.txt", "later work");
    // Uncommitted work stays as it is.
    std::fs::write(repo.path().join("later.txt"), "not committed").unwrap();
    let tree_before = repo.git(&["rev-parse", "HEAD^{tree}"]);

    let message = run(
        &repo,
        Action::SplitCommit {
            id: target.clone(),
            paths: vec!["art.png".into()],
            first: "Code".into(),
            second: "Art".into(),
        },
    )
    .unwrap();
    assert!(message.starts_with("Split"), "{message}");
    let log = repo.git(&["log", "--format=%s", "-4"]);
    assert_eq!(log, "later work\nArt\nCode\nbase");
    assert_eq!(repo.git(&["rev-parse", "HEAD^{tree}"]), tree_before);
    assert_eq!(
        repo.git(&["show", "--format=", "--name-only", "HEAD~1"]),
        "art.png"
    );
    let first = repo.git(&["show", "--format=", "--name-only", "HEAD~2"]);
    assert_eq!(first, "a.txt\ncode.cpp");
    assert_eq!(
        repo.git(&["log", "-1", "--format=%an", "HEAD~1"]),
        repo.git(&["log", "-1", "--format=%an", &target])
    );
    assert_eq!(read(&repo, "later.txt"), "not committed");

    // Not every file, nor a file it doesn't change.
    let again = head(&repo);
    let all = Action::SplitCommit {
        id: again.clone(),
        paths: vec!["later.txt".into()],
        first: "x".into(),
        second: "y".into(),
    };
    assert!(run(&repo, all).is_err());
    let stranger = Action::SplitCommit {
        id: again,
        paths: vec!["nope.txt".into()],
        first: "x".into(),
        second: "y".into(),
    };
    assert!(run(&repo, stranger).is_err());
}
