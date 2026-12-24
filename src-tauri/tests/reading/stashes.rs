//! Uncommitted changes and stashes, wherever their commits are drawn, or aren't.

use super::*;

#[test]
fn shows_uncommitted_changes_and_stashes() {
    let _turn = remote_turn();
    let mut repo = TempRepo::new("worktree");
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("b.txt", "Second");
    // A stash made on top of the second commit…
    std::fs::write(repo.path().join("a.txt"), "stashed change").unwrap();
    repo.clock += 60;
    repo.git(&["stash", "push", "--quiet", "-m", "Half-done idea"]);
    // …then another commit, with uncommitted changes on top of it.
    let third = repo.commit("c.txt", "Third");
    std::fs::write(repo.path().join("b.txt"), "modified").unwrap();
    std::fs::write(repo.path().join("d.txt"), "staged").unwrap();
    repo.git(&["add", "d.txt"]);
    std::fs::write(repo.path().join("e.txt"), "untracked").unwrap();

    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    let kinds: Vec<RowKind> = snapshot.commits.iter().map(|c| c.kind).collect();
    assert_eq!(
        kinds,
        vec![
            RowKind::Worktree,
            RowKind::Commit,
            RowKind::Stash,
            RowKind::Commit,
            RowKind::Commit
        ]
    );

    let worktree = &snapshot.commits[0];
    assert_eq!(worktree.id, repo::WORKTREE_ID);
    assert_eq!(worktree.parents, vec![third.clone()]);
    assert!(worktree.graph.lines.iter().all(|line| line.dashed));
    let status = snapshot.worktree.as_ref().unwrap();
    assert_eq!(files(&status.staged), vec![("d.txt", FileStatus::Added)]);
    assert_eq!(
        files(&status.unstaged),
        vec![
            ("b.txt", FileStatus::Modified),
            ("e.txt", FileStatus::Untracked)
        ]
    );

    assert_eq!(snapshot.commits[1].id, third);
    let stash = &snapshot.commits[2];
    assert_eq!(stash.summary, "On main: Half-done idea");
    assert_eq!(
        stash.parents,
        vec![second.clone()],
        "only the commit the stash was made from"
    );
    assert_eq!(stash.refs.len(), 1);
    assert_eq!(
        (stash.refs[0].name.as_str(), stash.refs[0].kind),
        ("stash@{0}", RefKind::Stash)
    );
    assert!(stash.graph.lines.iter().any(|line| line.dashed));
    assert_eq!(snapshot.commits[3].id, second);
    assert_eq!(snapshot.commits[4].id, first);

    let details = repo::details(repo.path(), &stash.id).unwrap();
    assert_eq!(files(&details.files), vec![("a.txt", FileStatus::Modified)]);
}

#[test]
fn lists_the_files_in_new_folders_and_folds_big_ones() {
    let mut repo = TempRepo::new("new-folders");
    std::fs::create_dir_all(repo.path().join("Art")).unwrap();
    repo.commit("Art/kept.txt", "Initial commit");
    let write = |path: &str| {
        let path = repo.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "new").unwrap();
    };
    // A new folder in a tracked one, with a folder of its own: each file is listed.
    write("Art/Sketches/a.png");
    write("Art/Sketches/b.png");
    write("Art/Sketches/old/c.png");
    // A new file beside tracked ones.
    write("Art/new.txt");
    // A new folder with too many files to list: the folder alone.
    for n in 0..=NEW_FOLDER_FILES_LISTED {
        write(&format!("Renders/frame{n:04}.png"));
    }
    // A repository inside this one: listed whole, as git does.
    std::fs::create_dir_all(repo.path().join("vendor/tool")).unwrap();
    repo.git(&["-C", "vendor/tool", "init", "--quiet"]);
    write("vendor/tool/main.c");

    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    let status = snapshot.worktree.as_ref().unwrap();
    let mut listed = files(&status.unstaged);
    listed.sort_by_key(|(path, _)| *path);
    assert_eq!(
        listed,
        vec![
            ("Art/Sketches/a.png", FileStatus::Untracked),
            ("Art/Sketches/b.png", FileStatus::Untracked),
            ("Art/Sketches/old/c.png", FileStatus::Untracked),
            ("Art/new.txt", FileStatus::Untracked),
            ("Renders/", FileStatus::Untracked),
            ("vendor/tool/", FileStatus::Untracked),
        ]
    );
}

#[test]
fn shows_a_stash_whose_commit_was_rebased_away() {
    let mut repo = TempRepo::new("stash-rebased");
    let first = repo.commit("a.txt", "First");
    repo.git(&["checkout", "--quiet", "-b", "feature"]);
    let work = repo.commit("b.txt", "Feature work");
    let stashed = repo.stash("b.txt", "Half-done idea");
    repo.git(&["checkout", "--quiet", "main"]);
    let moved = repo.commit("c.txt", "Main moves on");
    repo.git(&["checkout", "--quiet", "feature"]);
    repo.clock += 60;
    repo.git(&["rebase", "--quiet", "main"]);
    let rebased = head(&repo);
    assert_ne!(rebased, work);

    let snapshot = repo::load(repo.path(), 100, false).unwrap();
    // The commit it was made from is on no branch anymore, so it isn't loaded…
    assert!(snapshot.commits.iter().all(|row| row.id != work));
    // …but the stash is still a row, labelled, and still made from that commit.
    let row_ = row(&snapshot, &stashed);
    assert_eq!(row_.kind, RowKind::Stash);
    assert_eq!(row_.summary, "On feature: Half-done idea");
    assert_eq!(row_.parents, vec![work.clone()]);
    let labels: Vec<(&str, RefKind)> = row_
        .refs
        .iter()
        .map(|label| (label.name.as_str(), label.kind))
        .collect();
    assert_eq!(labels, vec![("stash@{0}", RefKind::Stash)]);
    // It's drawn joined to the commit its branch started from, with a dashed line.
    assert!(drawn_into(&snapshot, &stashed, &first));
    assert!(!drawn_into(&snapshot, &stashed, &moved));
    assert!(position(&snapshot, &stashed) < position(&snapshot, &first));
    let leaving: Vec<_> = row_
        .graph
        .lines
        .iter()
        .filter(|line| line.kind == LineKind::Bottom)
        .collect();
    assert!(!leaving.is_empty());
    assert!(leaving.iter().all(|line| line.dashed));
    assert!(snapshot.unlisted.is_empty(), "{:?}", snapshot.unlisted);
    // The rest of the history is drawn as before.
    assert!(drawn_into(&snapshot, &rebased, &moved));
    assert!(drawn_into(&snapshot, &moved, &first));
}

#[test]
fn shows_a_stash_whose_branch_was_deleted() {
    let mut repo = TempRepo::new("stash-deleted-branch");
    let first = repo.commit("a.txt", "First");
    repo.git(&["checkout", "--quiet", "-b", "experiment"]);
    repo.commit("b.txt", "Try one thing");
    let last = repo.commit("c.txt", "Try another");
    let stashed = repo.stash("c.txt", "Not sure yet");
    repo.git(&["checkout", "--quiet", "main"]);
    let after = repo.commit("d.txt", "Carry on");
    repo.git(&["branch", "--quiet", "-D", "experiment"]);

    let snapshot = repo::load(repo.path(), 100, false).unwrap();
    let ids: Vec<&str> = snapshot.commits.iter().map(|row| row.id.as_str()).collect();
    assert_eq!(ids, vec![after.as_str(), stashed.as_str(), first.as_str()]);
    assert_eq!(row(&snapshot, &stashed).parents, vec![last]);
    assert!(drawn_into(&snapshot, &stashed, &first));
    assert!(snapshot.unlisted.is_empty());
}

#[test]
fn shows_a_stash_on_a_hidden_branch_joined_to_what_is_shown() {
    let mut repo = TempRepo::new("stash-hidden-branch");
    let first = repo.commit("a.txt", "First");
    repo.git(&["checkout", "--quiet", "-b", "side"]);
    let side = repo.commit("b.txt", "Side work");
    let stashed = repo.stash("b.txt", "On the side");
    repo.git(&["checkout", "--quiet", "main"]);
    repo.commit("c.txt", "Main work");

    let options = LoadOptions {
        hidden: vec!["refs/heads/side".into()],
        ..options(100)
    };
    let snapshot = repo::load_with(repo.path(), options).unwrap();
    assert!(snapshot.commits.iter().all(|row| row.id != side));
    assert_eq!(row(&snapshot, &stashed).parents, vec![side]);
    assert!(drawn_into(&snapshot, &stashed, &first));
}

#[test]
fn several_stashes_keep_their_numbers_wherever_they_are_drawn() {
    let mut repo = TempRepo::new("stash-several");
    let first = repo.commit("a.txt", "First");
    repo.git(&["checkout", "--quiet", "-b", "feature"]);
    let work = repo.commit("b.txt", "Feature work");
    let old = repo.stash("b.txt", "Before the rebase");
    repo.git(&["checkout", "--quiet", "main"]);
    let moved = repo.commit("c.txt", "Main moves on");
    repo.git(&["checkout", "--quiet", "feature"]);
    repo.clock += 60;
    repo.git(&["rebase", "--quiet", "main"]);
    let rebased = head(&repo);
    let new = repo.stash("b.txt", "After the rebase");

    let snapshot = repo::load(repo.path(), 100, false).unwrap();
    let label = |id: &str| row(&snapshot, id).refs[0].name.clone();
    assert_eq!(label(&new), "stash@{0}");
    assert_eq!(label(&old), "stash@{1}");
    // The new one on the rebased commit, the old one joined to where the branch started.
    assert_eq!(row(&snapshot, &new).parents, vec![rebased.clone()]);
    assert!(drawn_into(&snapshot, &new, &rebased));
    assert_eq!(row(&snapshot, &old).parents, vec![work]);
    assert!(drawn_into(&snapshot, &old, &first));
    assert!(!drawn_into(&snapshot, &old, &moved));
}

#[test]
fn lists_a_stash_too_far_back_to_draw() {
    let mut repo = TempRepo::new("stash-far-back");
    let first = repo.commit("a.txt", "First");
    let stashed = repo.stash("a.txt", "Long ago");
    for n in 0..5 {
        repo.commit("b.txt", &format!("Later {n}"));
    }

    // All of it loaded: drawn on top of its commit, as always.
    let all = repo::load(repo.path(), 100, false).unwrap();
    assert!(drawn_into(&all, &stashed, &first));
    assert!(all.unlisted.is_empty());

    // Only the newest three: the stash isn't a row, but it's still listed.
    let some = repo::load(repo.path(), 3, false).unwrap();
    assert!(some.truncated);
    assert!(some.commits.iter().all(|row| row.id != stashed));
    assert_eq!(
        unlisted_stashes(&some),
        vec![("stash@{0}".to_owned(), stashed.clone(), vec![first.clone()])]
    );
    let unlisted = &some.unlisted[0];
    assert_eq!(unlisted.summary, "On main: Long ago");
    assert!(unlisted.graph.lines.is_empty(), "not drawn");
}

#[test]
fn lists_a_rebased_away_stash_too_far_back_to_draw() {
    let mut repo = TempRepo::new("stash-rebased-far-back");
    repo.commit("a.txt", "First");
    repo.git(&["checkout", "--quiet", "-b", "feature"]);
    let work = repo.commit("b.txt", "Feature work");
    let stashed = repo.stash("b.txt", "Half-done idea");
    repo.git(&["checkout", "--quiet", "main"]);
    for n in 0..5 {
        repo.commit("c.txt", &format!("Main {n}"));
    }
    repo.git(&["checkout", "--quiet", "feature"]);
    repo.clock += 60;
    repo.git(&["rebase", "--quiet", "main"]);

    let some = repo::load(repo.path(), 3, false).unwrap();
    assert!(some.commits.iter().all(|row| row.id != stashed));
    assert_eq!(
        unlisted_stashes(&some),
        vec![("stash@{0}".to_owned(), stashed, vec![work])]
    );
}

#[test]
fn lists_stashes_in_the_first_parent_view() {
    let mut repo = TempRepo::new("stash-first-parent");
    let first = repo.commit("a.txt", "First");
    let stashed = repo.stash("a.txt", "Half-done idea");
    repo.commit("b.txt", "Second");

    let options = LoadOptions {
        first_parent: true,
        ..options(100)
    };
    let snapshot = repo::load_with(repo.path(), options).unwrap();
    assert!(
        snapshot
            .commits
            .iter()
            .all(|row| row.kind == RowKind::Commit)
    );
    assert_eq!(
        unlisted_stashes(&snapshot),
        vec![("stash@{0}".to_owned(), stashed, vec![first])]
    );
}

#[test]
fn a_files_history_lists_a_rebased_away_stash() {
    let mut repo = TempRepo::new("stash-rebased-file");
    repo.commit("a.txt", "First");
    repo.git(&["checkout", "--quiet", "-b", "feature"]);
    let work = repo.commit("b.txt", "Feature work");
    let stashed = repo.stash("b.txt", "Half-done idea");
    repo.git(&["checkout", "--quiet", "main"]);
    repo.commit("c.txt", "Main moves on");
    repo.git(&["checkout", "--quiet", "feature"]);
    repo.clock += 60;
    repo.git(&["rebase", "--quiet", "main"]);

    let options = LoadOptions {
        paths: vec!["b.txt".into()],
        ..options(100)
    };
    let snapshot = repo::load_with(repo.path(), options).unwrap();
    assert!(
        snapshot
            .commits
            .iter()
            .all(|row| row.kind == RowKind::Commit)
    );
    assert_eq!(
        unlisted_stashes(&snapshot),
        vec![("stash@{0}".to_owned(), stashed, vec![work])]
    );
}

#[test]
fn stash_details_include_untracked_files() {
    let mut repo = TempRepo::new("stash-untracked");
    repo.commit("a.txt", "First");
    std::fs::write(repo.path().join("a.txt"), "changed").unwrap();
    std::fs::write(repo.path().join("new.txt"), "new").unwrap();
    repo.git(&[
        "stash",
        "push",
        "--quiet",
        "--include-untracked",
        "-m",
        "With a new file",
    ]);

    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    assert!(snapshot.worktree.is_none(), "the stash took every change");
    let stash = snapshot
        .commits
        .iter()
        .find(|c| c.kind == RowKind::Stash)
        .unwrap();
    let details = repo::details(repo.path(), &stash.id).unwrap();
    assert_eq!(
        files(&details.files),
        vec![
            ("a.txt", FileStatus::Modified),
            ("new.txt", FileStatus::Untracked)
        ]
    );
}
