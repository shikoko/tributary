//! Staging and unstaging everything while a merge or the like is stopped: it goes on, and
//! what has conflicts isn't marked as fixed.

use tributary_lib::actions::{Action, MergeMode, Side};
use tributary_lib::repo::{self, FileStatus, OperationKind, WorktreeStatus};

use crate::common::{TempRepo, head, parents, read, run, with_identity};

fn write(repo: &TempRepo, file: &str, text: &str) {
    std::fs::write(repo.path().join(file), text).unwrap();
}

fn commit(repo: &TempRepo, message: &str) {
    repo.git(&["add", "--all"]);
    repo.git(&["commit", "--quiet", "-m", message]);
}

fn changes(repo: &TempRepo) -> WorktreeStatus {
    repo::uncommitted_changes(repo.path())
        .unwrap()
        .unwrap_or_default()
}

fn staged(repo: &TempRepo) -> Vec<String> {
    let files = changes(repo).staged;
    files.into_iter().map(|file| file.path).collect()
}

/// The files that aren't staged, without the ones with conflicts.
fn unstaged(repo: &TempRepo) -> Vec<String> {
    let files = changes(repo).unstaged.into_iter();
    files
        .filter(|file| file.status != FileStatus::Conflicted)
        .map(|file| file.path)
        .collect()
}

/// The files with conflicts that are still to fix.
fn unfixed(repo: &TempRepo) -> Vec<String> {
    let files = changes(repo).conflicts.into_iter();
    files
        .filter(|file| file.fixed.is_none())
        .map(|file| file.path)
        .collect()
}

fn operation(repo: &TempRepo) -> Option<OperationKind> {
    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    snapshot.operation.map(|operation| operation.kind)
}

/// On main, with `feature` to bring in. It conflicts in a.txt and b.txt, in a picture, and in
/// a file it deletes; new.txt and the renamed moved.txt come in cleanly.
fn two_sides(name: &str) -> TempRepo {
    let repo = TempRepo::new(name);
    with_identity(&repo);
    write(&repo, "a.txt", "one\n");
    write(&repo, "b.txt", "one\n");
    write(&repo, "gone.txt", "one\n");
    write(&repo, "kept.txt", "one\n");
    write(&repo, "old.txt", "a file\nto rename\nof a few lines\n");
    std::fs::write(repo.path().join("coin.bin"), [0u8, 1]).unwrap();
    commit(&repo, "Start");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    write(&repo, "a.txt", "theirs\n");
    write(&repo, "b.txt", "theirs\n");
    write(&repo, "new.txt", "new\n");
    std::fs::write(repo.path().join("coin.bin"), [0u8, 2]).unwrap();
    std::fs::remove_file(repo.path().join("gone.txt")).unwrap();
    std::fs::rename(repo.path().join("old.txt"), repo.path().join("moved.txt")).unwrap();
    commit(&repo, "Theirs");
    repo.git(&["switch", "--quiet", "main"]);
    write(&repo, "a.txt", "mine\n");
    write(&repo, "b.txt", "mine\n");
    write(&repo, "gone.txt", "mine\n");
    std::fs::write(repo.path().join("coin.bin"), [0u8, 3]).unwrap();
    commit(&repo, "Mine");
    repo
}

const CONFLICTS: [&str; 4] = ["a.txt", "b.txt", "coin.bin", "gone.txt"];

fn stopped_merge(name: &str) -> TempRepo {
    let repo = two_sides(name);
    let merge = Action::Merge {
        target: "feature".into(),
        mode: MergeMode::Default,
    };
    run(&repo, merge).unwrap_err();
    assert_eq!(unfixed(&repo), CONFLICTS);
    assert_eq!(staged(&repo), ["moved.txt", "new.txt"]);
    repo
}

#[test]
fn staging_everything_leaves_the_conflicts_to_fix() {
    let repo = stopped_merge("stage-all-conflicts");
    // Changes of every kind besides the merge's: one edited, one new, one deleted.
    write(&repo, "new.txt", "new, and edited\n");
    write(&repo, "notes.txt", "not part of the merge\n");
    std::fs::remove_file(repo.path().join("kept.txt")).unwrap();
    run(&repo, Action::StageAll).unwrap();

    assert_eq!(unfixed(&repo), CONFLICTS);
    assert_eq!(unstaged(&repo), [""; 0]);
    assert_eq!(
        staged(&repo),
        ["kept.txt", "moved.txt", "new.txt", "notes.txt"]
    );
    assert!(read(&repo, "a.txt").contains("<<<<<<<"));
    assert_eq!(operation(&repo), Some(OperationKind::Merge));
}

#[test]
fn staging_everything_does_nothing_when_only_conflicts_are_left() {
    let repo = stopped_merge("stage-all-only-conflicts");
    run(&repo, Action::StageAll).unwrap();
    assert_eq!(unfixed(&repo), CONFLICTS);
    assert_eq!(staged(&repo), ["moved.txt", "new.txt"]);
}

#[test]
fn staging_everything_stages_a_conflict_fixed_in_an_editor() {
    let repo = stopped_merge("stage-all-fixed-by-hand");
    write(&repo, "a.txt", "mine and theirs\n");
    run(&repo, Action::StageAll).unwrap();
    assert_eq!(unfixed(&repo), CONFLICTS[1..]);
    assert_eq!(staged(&repo), ["a.txt", "moved.txt", "new.txt"]);
}

#[test]
fn unstaging_everything_keeps_the_merge() {
    let repo = stopped_merge("unstage-all-merge");
    let fix = Action::ResolveConflicts {
        paths: vec!["b.txt".into()],
        keep: Side::Theirs,
    };
    run(&repo, fix).unwrap();
    run(&repo, Action::UnstageAll).unwrap();

    assert_eq!(operation(&repo), Some(OperationKind::Merge));
    // The fixed file stays fixed, and the others are still to fix.
    assert_eq!(staged(&repo), ["b.txt"]);
    assert_eq!(unfixed(&repo), ["a.txt", "coin.bin", "gone.txt"]);
    // What had merged cleanly is unstaged, both halves of the rename too, and still there.
    assert_eq!(unstaged(&repo), ["moved.txt", "new.txt", "old.txt"]);
    assert_eq!(read(&repo, "new.txt"), "new\n");
    // With nothing more to unstage, it changes nothing.
    run(&repo, Action::UnstageAll).unwrap();
    assert_eq!(staged(&repo), ["b.txt"]);

    // Staged again, with the rest fixed, it's committed as the merge it is.
    run(&repo, Action::StageAll).unwrap();
    let rest = Action::ResolveConflicts {
        paths: unfixed(&repo),
        keep: Side::Mine,
    };
    run(&repo, rest).unwrap();
    let merge = Action::Commit {
        message: "Merge feature".into(),
        amend: false,
        no_verify: false,
    };
    run(&repo, merge).unwrap();
    assert_eq!(parents(&repo, "HEAD"), 2, "it isn't a merge");
    assert_eq!(repo.git(&["status", "--short"]), "");
}

/// Unstages everything once `action` has stopped at conflicts, with files staged by itself:
/// they aren't any more, and it's still stopped at the same conflicts.
fn keeps_going(repo: &TempRepo, action: Action, kind: OperationKind) {
    run(repo, action).unwrap_err();
    assert_eq!(operation(repo), Some(kind));
    let conflicts = unfixed(repo);
    assert!(!conflicts.is_empty(), "{kind:?}");
    assert_ne!(staged(repo), [""; 0], "{kind:?}");

    run(repo, Action::UnstageAll).unwrap();
    assert_eq!(staged(repo), [""; 0], "{kind:?}");
    assert_eq!(operation(repo), Some(kind));
    assert_eq!(unfixed(repo), conflicts);
}

#[test]
fn unstaging_everything_keeps_a_rebase() {
    let repo = two_sides("unstage-all-rebase");
    let rebase = Action::Rebase {
        onto: "feature".into(),
    };
    // Something main's commit has that doesn't conflict, to be staged when it stops.
    write(&repo, "extra.txt", "mine\n");
    repo.git(&["add", "--all"]);
    repo.git(&["commit", "--quiet", "--amend", "--no-edit"]);
    keeps_going(&repo, rebase, OperationKind::Rebase);
}

#[test]
fn unstaging_everything_keeps_a_cherry_pick() {
    let repo = two_sides("unstage-all-pick");
    let id = repo.git(&["rev-parse", "feature"]);
    keeps_going(&repo, Action::CherryPick { id }, OperationKind::CherryPick);
}

#[test]
fn unstaging_everything_keeps_a_revert() {
    let repo = two_sides("unstage-all-revert");
    write(&repo, "a.txt", "two\n");
    write(&repo, "extra.txt", "two\n");
    commit(&repo, "Two");
    let id = head(&repo);
    write(&repo, "a.txt", "three\n");
    commit(&repo, "Three");
    keeps_going(&repo, Action::Revert { id }, OperationKind::Revert);
}

#[test]
fn a_stashs_conflicts_stay_too() {
    let mut repo = TempRepo::new("stash-conflicts");
    with_identity(&repo);
    repo.commit("a.txt", "one\n");
    write(&repo, "a.txt", "stashed\n");
    write(&repo, "b.txt", "stashed\n");
    repo.git(&["stash", "push", "--quiet", "--include-untracked"]);
    let id = repo.git(&["rev-parse", "stash@{0}"]);
    write(&repo, "a.txt", "two\n");
    commit(&repo, "Two");
    run(&repo, Action::StashApply { index: 0, id }).unwrap_err();
    assert_eq!(operation(&repo), None);
    assert_eq!(unfixed(&repo), ["a.txt"]);

    write(&repo, "c.txt", "new\n");
    run(&repo, Action::StageAll).unwrap();
    assert!(staged(&repo).contains(&"c.txt".to_owned()));
    assert_eq!(unfixed(&repo), ["a.txt"]);
    run(&repo, Action::UnstageAll).unwrap();
    assert_eq!(staged(&repo), [""; 0]);
    assert_eq!(unfixed(&repo), ["a.txt"]);
}
