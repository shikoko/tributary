//! What's wrong in each conflicted file, how the fixed ones were fixed, who changed them on
//! each side, and which commit a rebase stopped at.

use tributary_lib::actions::{ConflictVersion, DiffSource, LineKind, WholeBecause};
use tributary_lib::repo::{ConflictKind, ConflictedFile, FixedWith, OperationProgress};

use super::*;

fn write(repo: &TempRepo, file: &str, text: &str) {
    std::fs::write(repo.path().join(file), text).unwrap();
}

fn conflicts(repo: &TempRepo) -> Vec<ConflictedFile> {
    repo::load(repo.path(), 100, true)
        .unwrap()
        .worktree
        .map(|status| status.conflicts)
        .unwrap_or_default()
}

/// Each file with what's wrong in it, how many conflicts it has, and how it was fixed.
fn told(files: &[ConflictedFile]) -> Vec<(&str, ConflictKind, Option<u32>, Option<FixedWith>)> {
    files
        .iter()
        .map(|file| (file.path.as_str(), file.kind, file.conflicts, file.fixed))
        .collect()
}

fn resolve(repo: &TempRepo, path: &str, keep: Side) -> String {
    let action = Action::ResolveConflicts {
        paths: vec![path.to_owned()],
        keep,
    };
    run(repo, action).unwrap()
}

/// On main, with a merge of `feature` stopped: two conflicts in store.txt, a binary file
/// both changed, a file each side deleted while the other changed it, and one both added.
fn stopped_merge(name: &str) -> TempRepo {
    let mut repo = TempRepo::new(name);
    with_identity(&repo);
    write(&repo, "store.txt", "one\n2\n3\n4\n5\n6\n7\n8\nnine\n");
    std::fs::write(repo.path().join("coin.bin"), [0u8, 1, 2]).unwrap();
    write(&repo, "mine-gone.txt", "a\nb\n");
    write(&repo, "theirs-gone.txt", "a\nb\n");
    repo.git(&["add", "."]);
    repo.git(&["commit", "--quiet", "-m", "Start"]);

    repo.git(&["switch", "--quiet", "--create", "feature"]);
    write(
        &repo,
        "store.txt",
        "one theirs\n2\n3\n4\n5\n6\n7\n8\nnine theirs\n",
    );
    std::fs::write(repo.path().join("coin.bin"), [0u8, 9, 9]).unwrap();
    write(&repo, "mine-gone.txt", "a\nb\ntheirs\n");
    repo.git(&["rm", "--quiet", "theirs-gone.txt"]);
    write(&repo, "both-new.txt", "theirs\n");
    repo.git(&["add", "."]);
    repo.git(&["commit", "--quiet", "-m", "Their changes"]);
    repo.commit("other.txt", "Something else of theirs");

    repo.git(&["switch", "--quiet", "main"]);
    write(
        &repo,
        "store.txt",
        "one mine\n2\n3\n4\n5\n6\n7\n8\nnine mine\n",
    );
    std::fs::write(repo.path().join("coin.bin"), [0u8, 5, 5]).unwrap();
    repo.git(&["rm", "--quiet", "mine-gone.txt"]);
    write(&repo, "theirs-gone.txt", "a\nb\nmine\n");
    write(&repo, "both-new.txt", "mine\n");
    repo.git(&["add", "."]);
    repo.git(&["commit", "--quiet", "-m", "My changes"]);
    let merge = Action::Merge {
        target: "feature".into(),
        mode: MergeMode::Default,
    };
    run(&repo, merge).unwrap_err();
    repo
}

#[test]
fn says_whats_wrong_in_each_file_and_how_it_was_fixed() {
    use ConflictKind::{BothChanged, MineDeleted, TheirsDeleted};
    let repo = stopped_merge("conflicted-files");
    assert_eq!(
        told(&conflicts(&repo)),
        [
            ("both-new.txt", BothChanged, Some(1), None),
            ("coin.bin", BothChanged, None, None),
            ("mine-gone.txt", MineDeleted, None, None),
            ("store.txt", BothChanged, Some(2), None),
            ("theirs-gone.txt", TheirsDeleted, None, None),
        ]
    );

    // Fixed, each stays in the list with what it was fixed with.
    resolve(&repo, "coin.bin", Side::Theirs);
    resolve(&repo, "both-new.txt", Side::Mine);
    assert_eq!(
        resolve(&repo, "theirs-gone.txt", Side::Mine),
        "Kept theirs-gone.txt"
    );
    assert_eq!(
        resolve(&repo, "mine-gone.txt", Side::Mine),
        "Deleted mine-gone.txt"
    );
    let fixed = Action::ResolveWithText {
        file: "store.txt".into(),
        text: "both\n2\n3\n4\n5\n6\n7\n8\nboth\n".into(),
    };
    run(&repo, fixed).unwrap();
    assert_eq!(
        told(&conflicts(&repo)),
        [
            ("both-new.txt", BothChanged, None, Some(FixedWith::Mine)),
            ("coin.bin", BothChanged, None, Some(FixedWith::Theirs)),
            ("mine-gone.txt", MineDeleted, None, Some(FixedWith::Deleted)),
            ("store.txt", BothChanged, None, Some(FixedWith::Edited)),
            (
                "theirs-gone.txt",
                TheirsDeleted,
                None,
                Some(FixedWith::Mine)
            ),
        ]
    );

    // One put back is a conflict again, and the others stay fixed.
    let undo = Action::RecreateConflicts {
        paths: vec!["store.txt".into()],
    };
    run(&repo, undo).unwrap();
    let files = conflicts(&repo);
    assert_eq!(files.iter().filter(|file| file.fixed.is_some()).count(), 4);
    assert_eq!(files[3].conflicts, Some(2));
    assert_eq!(files[3].fixed, None);

    // Committed, there's nothing to list.
    resolve(&repo, "store.txt", Side::Mine);
    run(&repo, Action::ContinueOperation).unwrap();
    assert_eq!(parents(&repo, "HEAD"), 2);
    assert_eq!(conflicts(&repo), []);
}

#[test]
fn a_merge_fixed_by_keeping_only_mine_is_still_there_to_commit() {
    let mut repo = TempRepo::new("conflicts-all-mine");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("a.txt", "feature");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("a.txt", "main");
    let merge = Action::Merge {
        target: "feature".into(),
        mode: MergeMode::Default,
    };
    run(&repo, merge).unwrap_err();
    resolve(&repo, "a.txt", Side::Mine);
    // Nothing differs from the last commit, but the fixed file can still be put back.
    let status = repo::load(repo.path(), 100, true)
        .unwrap()
        .worktree
        .expect("the merge's changes");
    assert!(status.staged.is_empty() && status.unstaged.is_empty());
    assert_eq!(status.conflicts.len(), 1);
    // The commit box can commit it, with no files changed.
    let commit = Action::Commit {
        message: "Merge feature, keeping main's".into(),
        amend: false,
        no_verify: false,
    };
    run(&repo, commit).unwrap();
    assert_eq!(parents(&repo, "HEAD"), 2);
    assert_eq!(conflicts(&repo), []);
}

#[test]
fn finds_who_changed_a_conflicted_file_on_each_side() {
    let repo = stopped_merge("conflict-sides");
    let sides = actions::conflict_sides(repo.path(), "store.txt").unwrap();
    let mine = sides.mine.unwrap();
    assert_eq!(mine.summary, "My changes");
    assert_eq!(mine.id, head(&repo));
    assert!(!mine.author.is_empty() && mine.time > 0);
    // Not the branch's last commit, which changed something else.
    let theirs = sides.theirs.unwrap();
    assert_eq!(theirs.summary, "Their changes");
    assert_eq!(theirs.id, repo.git(&["rev-parse", "feature~1"]));
    // For a deleted file, the commit that deleted it.
    let sides = actions::conflict_sides(repo.path(), "theirs-gone.txt").unwrap();
    assert_eq!(sides.theirs.unwrap().summary, "Their changes");
    // Nobody, once nothing is going on.
    run(&repo, Action::AbortOperation).unwrap();
    let sides = actions::conflict_sides(repo.path(), "store.txt").unwrap();
    assert_eq!((sides.mine, sides.theirs), (None, None));
}

/// The lines added and removed between two of the versions of a conflicted file.
fn between(repo: &TempRepo, file: &str, from: ConflictVersion, to: ConflictVersion) -> Vec<String> {
    let source = DiffSource::Conflict { from, to };
    let diff = actions::file_diff(repo.path(), source, file, None, false).unwrap();
    assert!(!diff.binary);
    let lines = diff.hunks.into_iter().flat_map(|hunk| hunk.lines);
    lines
        .filter_map(|line| match line.kind {
            LineKind::Added => Some(format!("+{}", line.text)),
            LineKind::Removed => Some(format!("-{}", line.text)),
            LineKind::Context => None,
        })
        .collect()
}

#[test]
fn shows_what_a_side_changed_in_a_conflicted_file() {
    use ConflictVersion::{Base, Mine, Theirs};
    let repo = stopped_merge("conflict-diff");
    assert_eq!(between(&repo, "theirs-gone.txt", Base, Mine), ["+mine"]);
    assert_eq!(between(&repo, "mine-gone.txt", Base, Theirs), ["+theirs"]);
    assert_eq!(
        between(&repo, "both-new.txt", Mine, Theirs),
        ["-mine", "+theirs"]
    );
    // A version that isn't there is empty.
    assert_eq!(between(&repo, "both-new.txt", Base, Mine), ["+mine"]);
    assert_eq!(
        between(&repo, "theirs-gone.txt", Base, Theirs),
        ["-a", "-b"]
    );
    // Not text: by size.
    let source = DiffSource::Conflict {
        from: Mine,
        to: Theirs,
    };
    let diff = actions::file_diff(repo.path(), source, "coin.bin", None, false).unwrap();
    assert!(diff.binary);
    assert_eq!((diff.size_before, diff.size_after), (Some(3), Some(3)));
}

/// Why a conflicted file is taken whole, or None when it's fixed line by line.
fn whole(repo: &TempRepo, file: &str) -> Option<WholeBecause> {
    let conflict = actions::conflict_text(repo.path(), file).unwrap();
    assert_eq!(conflict.text.is_none(), conflict.whole.is_some());
    conflict.whole
}

#[test]
fn says_which_files_are_taken_whole_and_why() {
    let repo = stopped_merge("conflict-whole");
    assert_eq!(whole(&repo, "store.txt"), None);
    assert_eq!(whole(&repo, "coin.bin"), Some(WholeBecause::NotText));
    write(&repo, "store.txt", "one, fixed in an editor\n");
    assert_eq!(whole(&repo, "store.txt"), None);
    std::fs::write(repo.path().join("store.txt"), b"<<<<<<< caf\xe9\n").unwrap();
    assert_eq!(whole(&repo, "store.txt"), Some(WholeBecause::NotUtf8));
    write(&repo, "store.txt", &"long\n".repeat(1_100_000));
    assert_eq!(whole(&repo, "store.txt"), Some(WholeBecause::TooBig));
    std::fs::remove_file(repo.path().join("store.txt")).unwrap();
    assert_eq!(whole(&repo, "store.txt"), Some(WholeBecause::Gone));
}

#[test]
fn a_file_git_is_told_not_to_merge_is_taken_whole() {
    let mut repo = TempRepo::new("conflict-not-merged");
    with_identity(&repo);
    repo.commit(".gitattributes", "*.lock -merge\n");
    repo.commit("deps.lock", "one\ntwo\n");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("deps.lock", "one\ntwo theirs\n");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("deps.lock", "one mine\ntwo\n");
    let merge = Action::Merge {
        target: "feature".into(),
        mode: MergeMode::Default,
    };
    run(&repo, merge).unwrap_err();
    // It's as mine is, with nothing marked, which isn't the same as having no conflicts left.
    let mine = std::fs::read_to_string(repo.path().join("deps.lock")).unwrap();
    assert!(mine.starts_with("one mine"), "{mine}");
    let both = ("deps.lock", ConflictKind::BothChanged, None, None);
    assert_eq!(told(&conflicts(&repo)), [both]);
    assert_eq!(whole(&repo, "deps.lock"), Some(WholeBecause::NotMerged));
    // Checked out with the line endings of Windows, too.
    write(&repo, "deps.lock", &mine.replace('\n', "\r\n"));
    assert_eq!(told(&conflicts(&repo)), [both]);
    // Edited since: it's as you want it.
    write(&repo, "deps.lock", "one mine\ntwo theirs\n");
    assert_eq!(conflicts(&repo)[0].conflicts, Some(0));
    assert_eq!(whole(&repo, "deps.lock"), None);
}

#[test]
fn a_rebase_says_which_commit_it_stopped_at_and_whose_each_side_is() {
    use ConflictVersion::{Base, Mine};
    let mut repo = TempRepo::new("rebase-progress");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.commit("gone.txt", "gone\n");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("b.txt", "First of mine");
    write(&repo, "gone.txt", "gone\nstill used\n");
    write(&repo, "a.txt", "feature\n");
    repo.git(&[
        "commit",
        "--quiet",
        "-am",
        "Second of mine\n\nWith more to say.",
    ]);
    repo.commit("c.txt", "Third of mine");
    repo.git(&["switch", "--quiet", "main"]);
    repo.git(&["rm", "--quiet", "gone.txt"]);
    write(&repo, "a.txt", "main\n");
    repo.git(&["commit", "--quiet", "-am", "Tidy up on main"]);
    repo.git(&["switch", "--quiet", "feature"]);

    let rebase = Action::Rebase {
        onto: "main".into(),
    };
    run(&repo, rebase).unwrap_err();
    let operation = |repo: &TempRepo| repo::load(repo.path(), 100, false).unwrap().operation;
    assert_eq!(
        operation(&repo).unwrap().progress,
        Some(OperationProgress {
            step: 2,
            total: 3,
            summary: Some("Second of mine".into()),
        })
    );
    // "Mine" is the branch being rebased, though git calls it "theirs" here.
    assert_eq!(
        told(&conflicts(&repo)),
        [
            ("a.txt", ConflictKind::BothChanged, Some(1), None),
            ("gone.txt", ConflictKind::TheirsDeleted, None, None),
        ]
    );
    assert_eq!(between(&repo, "gone.txt", Base, Mine), ["+still used"]);
    let sides = actions::conflict_sides(repo.path(), "a.txt").unwrap();
    assert_eq!(sides.mine.unwrap().summary, "Second of mine");
    assert_eq!(sides.theirs.unwrap().summary, "Tidy up on main");

    resolve(&repo, "gone.txt", Side::Mine);
    resolve(&repo, "a.txt", Side::Mine);
    assert!(
        conflicts(&repo)
            .iter()
            .all(|file| file.fixed == Some(FixedWith::Mine))
    );
    run(&repo, Action::ContinueOperation).unwrap();
    assert!(operation(&repo).is_none());
    assert_eq!(repo.git(&["rev-list", "--count", "main..feature"]), "3");
}

#[test]
fn a_rebases_next_stop_lists_only_its_own_files() {
    let mut repo = TempRepo::new("rebase-two-stops");
    with_identity(&repo);
    repo.commit("a.txt", "base a");
    repo.commit("b.txt", "base b");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("a.txt", "Mine in a");
    repo.commit("b.txt", "Mine in b");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("a.txt", "Main in a");
    repo.commit("b.txt", "Main in b");
    repo.git(&["switch", "--quiet", "feature"]);
    let rebase = Action::Rebase {
        onto: "main".into(),
    };
    run(&repo, rebase).unwrap_err();
    assert_eq!(conflicts(&repo)[0].path, "a.txt");
    resolve(&repo, "a.txt", Side::Mine);
    run(&repo, Action::ContinueOperation).unwrap_err();
    let files = conflicts(&repo);
    assert_eq!(files.len(), 1, "{files:?}");
    assert_eq!((files[0].path.as_str(), files[0].fixed), ("b.txt", None));
    let operation = repo::load(repo.path(), 100, false)
        .unwrap()
        .operation
        .unwrap();
    let progress = operation.progress.unwrap();
    assert_eq!((progress.step, progress.total), (2, 2));
}

#[test]
fn a_cherry_pick_and_a_revert_say_whose_each_side_is() {
    let mut repo = TempRepo::new("pick-sides");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    let picked = repo.commit("a.txt", "To pick");
    repo.git(&["switch", "--quiet", "main"]);
    let mine = repo.commit("a.txt", "On main");
    let pick = Action::CherryPick { id: picked.clone() };
    run(&repo, pick).unwrap_err();
    let sides = actions::conflict_sides(repo.path(), "a.txt").unwrap();
    assert_eq!(sides.mine.unwrap().id, mine);
    assert_eq!(sides.theirs.unwrap().id, picked);
    let operation = repo::load(repo.path(), 100, false).unwrap().operation;
    assert_eq!(operation.unwrap().progress, None, "only for a rebase");
    run(&repo, Action::AbortOperation).unwrap();

    let later = repo.commit("a.txt", "Later on main");
    let revert = Action::Revert { id: mine.clone() };
    run(&repo, revert).unwrap_err();
    let sides = actions::conflict_sides(repo.path(), "a.txt").unwrap();
    assert_eq!(sides.mine.unwrap().id, later);
    assert_eq!(sides.theirs.unwrap().id, mine);
}

#[test]
fn finds_who_changed_the_lines_of_each_conflict() {
    let mut repo = TempRepo::new("conflict-lines");
    with_identity(&repo);
    let file = |top: &str, middle: &str, end: &str| {
        let gap = "same\n".repeat(8);
        format!("{top}\n{gap}{middle}\n{gap}{end}\n")
    };
    repo.commit("a.txt", &file("top", "middle", "end"));
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("a.txt", &file("their top", "middle", "end"));
    let their_top = head(&repo);
    repo.commit("a.txt", &file("their top", "their middle", "their end"));
    let their_rest = head(&repo);
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("a.txt", &file("my top", "my middle", "end"));
    let only_mine = head(&repo);

    let ids = |repo: &TempRepo| -> Vec<(Option<String>, Option<String>)> {
        let sides = actions::conflict_sides(repo.path(), "a.txt").unwrap();
        let id = |side: Option<actions::SideCommit>| side.map(|commit| commit.id);
        let each = sides.conflicts.into_iter();
        each.map(|one| (id(one.mine), id(one.theirs))).collect()
    };
    let some = |id: &String| Some(id.clone());
    let merge = Action::Merge {
        target: "feature".into(),
        mode: MergeMode::Default,
    };
    run(&repo, merge).unwrap_err();
    assert_eq!(
        ids(&repo),
        [
            (some(&only_mine), some(&their_top)),
            (some(&only_mine), some(&their_rest)),
        ]
    );
    // Fixed: there's nothing left to say it of.
    resolve(&repo, "a.txt", Side::Mine);
    assert_eq!(ids(&repo), []);
    run(&repo, Action::AbortOperation).unwrap();

    // While feature is rebased onto main, "mine" is the commit made again.
    repo.git(&["switch", "--quiet", "feature"]);
    let onto = Action::Rebase {
        onto: "main".into(),
    };
    run(&repo, onto).unwrap_err();
    assert_eq!(ids(&repo), [(some(&their_top), some(&only_mine))]);
}
