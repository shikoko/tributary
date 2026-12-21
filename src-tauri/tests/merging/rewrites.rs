//! Rewriting history: interactive rebases, fixups, new messages and squashes.

use super::*;

#[test]
fn rewrites_history_interactively() {
    use actions::{RebaseStep, StepAction};
    let mut repo = TempRepo::new("interactive");
    with_identity(&repo);
    let base = repo.commit("base.txt", "base");
    let a = repo.commit("a.txt", "Add a");
    let b = repo.commit("b.txt", "Add b");
    let c = repo.commit("c.txt", "Add c");
    let d = repo.commit("d.txt", "Add d");
    let e = repo.commit("e.txt", "Add e");
    let f = repo.commit("f.txt", "Add f");
    let step = |id: &str, action: StepAction| RebaseStep {
        id: id.to_owned(),
        action,
        message: None,
    };

    let missing = run(
        &repo,
        Action::InteractiveRebase {
            onto: base.clone(),
            steps: vec![step(&a, StepAction::Pick)],
        },
    );
    assert!(missing.unwrap_err().contains("changed"));
    let squash_first = run(
        &repo,
        Action::InteractiveRebase {
            onto: d.clone(),
            steps: vec![step(&e, StepAction::Squash), step(&f, StepAction::Pick)],
        },
    );
    assert!(squash_first.unwrap_err().contains("oldest"));

    let steps = vec![
        step(&b, StepAction::Pick),
        step(&a, StepAction::Pick),
        RebaseStep {
            id: c.clone(),
            action: StepAction::Reword,
            message: Some("Add c, reworded\n\nWith a body.".into()),
        },
        step(&d, StepAction::Fixup),
        step(&e, StepAction::Squash),
        step(&f, StepAction::Drop),
    ];
    let message = run(
        &repo,
        Action::InteractiveRebase {
            onto: base.clone(),
            steps,
        },
    )
    .unwrap();
    assert_eq!(message, "Rewrote main's history");
    assert_eq!(
        repo.git(&["log", "--format=%s", &format!("{base}..HEAD")]),
        "Add c, reworded\nAdd a\nAdd b"
    );
    let combined = repo.git(&["log", "-1", "--format=%B"]);
    assert!(combined.contains("With a body."), "{combined}");
    assert!(
        combined.contains("Add e"),
        "squash keeps both messages: {combined}"
    );
    assert!(
        !combined.contains("Add d"),
        "fixup drops its message: {combined}"
    );
    assert!(!combined.contains('#'), "no comment lines: {combined}");
    for file in ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"] {
        assert!(repo.path().join(file).exists(), "{file}");
    }
    assert!(!repo.path().join("f.txt").exists(), "dropped");
    assert_eq!(repo.git(&["status", "--porcelain"]), "");
    assert!(
        !repo.path().join(".git/tributary-rebase").exists(),
        "cleaned up"
    );

    // History with merges is left alone.
    repo.git(&["switch", "--quiet", "--create", "side"]);
    let side = repo.commit("side.txt", "side");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("main.txt", "main");
    repo.git(&["merge", "--quiet", "--no-edit", "side"]);
    let ids = repo.git(&["rev-list", &format!("{base}..HEAD")]);
    let steps = ids
        .lines()
        .rev()
        .map(|id| step(id, StepAction::Pick))
        .collect();
    let merges = run(&repo, Action::InteractiveRebase { onto: base, steps });
    assert!(merges.unwrap_err().contains("merges"), "{side}");
}

#[test]
fn fixes_up_an_earlier_commit_with_the_staged_changes() {
    let mut repo = TempRepo::new("fixup");
    with_identity(&repo);
    let root = repo.commit("base.txt", "base");
    let a = repo.commit("a.txt", "Add a");
    repo.commit("b.txt", "Add b");

    let nothing = run(&repo, Action::FixupInto { id: a.clone() });
    assert!(nothing.unwrap_err().contains("Stage"));

    // The fix for a, staged; an unrelated edit to b, not staged.
    std::fs::write(repo.path().join("a.txt"), "a, fixed\n").unwrap();
    std::fs::write(repo.path().join("b.txt"), "b, still working on it\n").unwrap();
    repo.git(&["add", "a.txt"]);
    let message = run(&repo, Action::FixupInto { id: a.clone() }).unwrap();
    assert_eq!(
        message,
        format!("Fixed up {} with your staged changes", &a[..7])
    );
    assert_eq!(
        repo.git(&["log", "--format=%s", &format!("{root}..HEAD")]),
        "Add b\nAdd a",
        "no fixup commit left"
    );
    assert_eq!(repo.git(&["show", "HEAD~1:a.txt"]), "a, fixed");
    assert_eq!(read(&repo, "b.txt"), "b, still working on it\n");
    assert_eq!(repo.git(&["status", "--porcelain"]), "M b.txt");

    // The very first commit can be fixed up too.
    std::fs::write(repo.path().join("base.txt"), "base, fixed\n").unwrap();
    repo.git(&["add", "base.txt"]);
    run(&repo, Action::FixupInto { id: root }).unwrap();
    assert_eq!(repo.git(&["show", "HEAD~2:base.txt"]), "base, fixed");
    assert_eq!(repo.git(&["rev-list", "--count", "HEAD"]), "3");

    // Not on the checked-out branch: refused.
    repo.git(&["switch", "--quiet", "--create", "side"]);
    let side = repo.commit("side.txt", "side");
    repo.git(&["switch", "--quiet", "main"]);
    repo.git(&["add", "b.txt"]);
    let elsewhere = run(&repo, Action::FixupInto { id: side });
    assert!(elsewhere.unwrap_err().contains("isn't part of"));
}

#[test]
fn edits_a_commit_message_keeping_the_changes_where_they_are() {
    let mut repo = TempRepo::new("edit-message");
    with_identity(&repo);
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("b.txt", "Second");
    let third = repo.commit("c.txt", "Third");
    // A branch built on main's last commit, moved along when it's made again.
    repo.git(&["branch", "stacked"]);

    let empty = run(
        &repo,
        Action::EditMessage {
            id: third.clone(),
            message: " \n".into(),
        },
    );
    assert!(empty.unwrap_err().contains("Write the new message"));

    // The newest commit: amended, with what's staged left out of it.
    std::fs::write(repo.path().join("c.txt"), "staged, not part of it").unwrap();
    repo.git(&["add", "c.txt"]);
    let done = outcome(
        &repo,
        Action::EditMessage {
            id: third.clone(),
            message: "Third, reworded\n\nWith a description.".into(),
        },
    );
    assert_eq!(done.message, "Edited the message: Third, reworded");
    assert_eq!(done.commit, Some(head(&repo)));
    assert_eq!(
        repo.git(&["log", "-1", "--format=%B"]),
        "Third, reworded\n\nWith a description."
    );
    assert_eq!(repo.git(&["rev-parse", "HEAD~1"]), second);
    assert_eq!(
        repo.git(&["rev-parse", "HEAD^{tree}"]),
        repo.git(&["rev-parse", &format!("{third}^{{tree}}")])
    );
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "c.txt");

    // Undone, it's back on the commit it was, with what's staged still staged.
    let undo = run(&repo, done.undo.expect("a new message can be undone")).unwrap();
    assert_eq!(
        undo,
        format!("Moved main back to {}; the changes are staged", &third[..7])
    );
    assert_eq!(head(&repo), third);
    assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "c.txt");
    repo.git(&["reset", "--quiet"]);
    repo.git(&["checkout", "--quiet", "--", "c.txt"]);

    // An older one: the commits after it are made again on top of it, with what isn't
    // committed put aside meanwhile.
    std::fs::write(repo.path().join("a.txt"), "still working on it").unwrap();
    let done = outcome(
        &repo,
        Action::EditMessage {
            id: second.clone(),
            message: "Second, reworded".into(),
        },
    );
    assert_eq!(
        done.message,
        "Edited the message: Second, reworded, and moved stacked along"
    );
    assert_eq!(
        repo.git(&["log", "--format=%s"]),
        "Third\nSecond, reworded\nFirst"
    );
    assert_eq!(done.commit, Some(repo.git(&["rev-parse", "HEAD~1"])));
    assert_eq!(repo.git(&["rev-parse", "stacked"]), head(&repo));
    assert_eq!(read(&repo, "a.txt"), "still working on it");
    assert_eq!(repo.git(&["status", "--porcelain"]), "M a.txt");
    // Undone, the branch is back where it was, the changes still not committed.
    let undo = run(&repo, done.undo.expect("a new message can be undone")).unwrap();
    assert_eq!(undo, format!("Moved main back to {}", &third[..7]));
    assert_eq!(head(&repo), third);
    assert_eq!(repo.git(&["status", "--porcelain"]), "M a.txt");

    // The very first commit, too.
    let done = outcome(
        &repo,
        Action::EditMessage {
            id: first,
            message: "First, reworded".into(),
        },
    );
    assert_eq!(
        repo.git(&["log", "--format=%s"]),
        "Third\nSecond\nFirst, reworded"
    );
    assert_eq!(done.commit, Some(repo.git(&["rev-parse", "HEAD~2"])));

    // A merge, before the newest commit: refused.
    repo.git(&["switch", "--quiet", "--create", "side", "HEAD~1"]);
    repo.commit("side.txt", "Side");
    repo.git(&["switch", "--quiet", "main"]);
    repo.git(&["merge", "--quiet", "--no-edit", "--no-ff", "side"]);
    let merge = head(&repo);
    repo.commit("d.txt", "Fourth");
    let refused = run(
        &repo,
        Action::EditMessage {
            id: merge,
            message: "Merged".into(),
        },
    );
    assert!(refused.unwrap_err().contains("merge commit"));
}

#[test]
fn squashes_commits_that_follow_one_another_into_one() {
    let mut repo = TempRepo::new("squash");
    with_identity(&repo);
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("b.txt", "Second");
    let third = repo.commit("c.txt", "Third");
    // Someone else's commit: the squashed one is still the oldest one's.
    repo.git(&[
        "commit",
        "--quiet",
        "--amend",
        "--no-edit",
        "--author",
        "Lena Fischer <lena@example.com>",
    ]);
    let third = {
        let _ = third;
        head(&repo)
    };
    let fourth = repo.commit("d.txt", "Fourth");
    // A branch built on main's last commit, moved along when it's made again.
    repo.git(&["branch", "stacked"]);
    let squash = |ids: &[&String], message: &str| Action::SquashCommits {
        ids: ids.iter().map(|id| (*id).clone()).collect(),
        message: message.into(),
    };

    let empty = run(&repo, squash(&[&second, &third], " \n"));
    assert!(
        empty
            .unwrap_err()
            .contains("Write the squashed commit's message")
    );
    let one = run(&repo, squash(&[&second], "Just one"));
    assert!(one.unwrap_err().contains("two or more"));
    let apart = run(&repo, squash(&[&second, &fourth], "With a gap"));
    assert!(apart.unwrap_err().contains("follow one another"));
    let backwards = run(&repo, squash(&[&third, &second], "Newest first"));
    assert!(backwards.unwrap_err().contains("follow one another"));
    assert_eq!(head(&repo), fourth);

    // Two in the middle: the commits after them are made again on top, with what isn't
    // committed put aside meanwhile.
    std::fs::write(repo.path().join("a.txt"), "still working on it").unwrap();
    let done = outcome(
        &repo,
        squash(&[&second, &third], "Second and third\n\n- Third"),
    );
    assert_eq!(
        done.message,
        "Squashed 2 commits into one, and moved stacked along"
    );
    assert_eq!(
        repo.git(&["log", "--format=%s"]),
        "Fourth\nSecond and third\nFirst"
    );
    assert_eq!(done.commit, Some(repo.git(&["rev-parse", "HEAD~1"])));
    assert_eq!(
        repo.git(&["log", "-1", "--format=%B", "HEAD~1"]),
        "Second and third\n\n- Third"
    );
    // The oldest one's author and date.
    assert_eq!(
        repo.git(&["log", "-1", "--format=%an %ad", "--date=raw", "HEAD~1"]),
        repo.git(&["log", "-1", "--format=%an %ad", "--date=raw", &second])
    );
    // The same files in the end.
    assert_eq!(
        repo.git(&["rev-parse", "HEAD^{tree}"]),
        repo.git(&["rev-parse", &format!("{fourth}^{{tree}}")])
    );
    assert_eq!(repo.git(&["rev-parse", "stacked"]), head(&repo));
    assert_eq!(read(&repo, "a.txt"), "still working on it");
    assert_eq!(repo.git(&["status", "--porcelain"]), "M a.txt");

    // Undone, the branch is back where it was, the changes still not committed.
    let undo = run(&repo, done.undo.expect("a squash can be undone")).unwrap();
    assert_eq!(undo, format!("Moved main back to {}", &fourth[..7]));
    assert_eq!(head(&repo), fourth);
    assert_eq!(repo.git(&["status", "--porcelain"]), "M a.txt");
    repo.git(&["checkout", "--quiet", "--", "a.txt"]);

    // The newest ones, from the very first commit: everything as one (stacked stayed on
    // the first squash, which undoing it didn't move back).
    let done = outcome(
        &repo,
        squash(&[&first, &second, &third, &fourth], "Everything"),
    );
    assert_eq!(done.message, "Squashed 4 commits into one");
    assert_eq!(repo.git(&["log", "--format=%s"]), "Everything");
    assert_eq!(done.commit, Some(head(&repo)));
    assert_eq!(
        repo.git(&["rev-parse", "HEAD^{tree}"]),
        repo.git(&["rev-parse", &format!("{fourth}^{{tree}}")])
    );
    run(&repo, done.undo.expect("a squash can be undone")).unwrap();
    assert_eq!(head(&repo), fourth);

    // A merge among them: refused.
    repo.git(&["switch", "--quiet", "--create", "side", "HEAD~1"]);
    repo.commit("side.txt", "Side");
    repo.git(&["switch", "--quiet", "main"]);
    repo.git(&["merge", "--quiet", "--no-edit", "--no-ff", "side"]);
    let merge = head(&repo);
    let refused = run(&repo, squash(&[&fourth, &merge], "With a merge"));
    assert!(refused.unwrap_err().contains("merge commit"));

    // Not on the checked-out branch: refused.
    repo.git(&["switch", "--quiet", "--create", "elsewhere", &first]);
    let one = repo.commit("e.txt", "Elsewhere one");
    let two = repo.commit("f.txt", "Elsewhere two");
    repo.git(&["switch", "--quiet", "main"]);
    let elsewhere = run(&repo, squash(&[&one, &two], "Elsewhere"));
    assert!(elsewhere.unwrap_err().contains("isn't part of"));
}
