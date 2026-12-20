//! Reading repositories: history, refs, uncommitted changes, stashes, the reflog.

mod common;

use common::{TempRepo, files, head, options, remote_turn, run, with_identity};
use tributary_lib::actions::Action;
use tributary_lib::error::Error;
use tributary_lib::graph::LineKind;
use tributary_lib::repo::{
    CommitRow, FileStatus, LoadOptions, NEW_FOLDER_FILES_LISTED, RefKind, RepoSnapshot, RowKind,
};
use tributary_lib::{actions, repo};

#[test]
fn reads_branches_merges_and_tags() {
    let mut repo = TempRepo::new("merge");
    let root = repo.commit("readme.md", "Initial commit");
    repo.git(&["checkout", "--quiet", "-b", "feature"]);
    let feature = repo.commit("feature.txt", "Add feature");
    repo.git(&["checkout", "--quiet", "main"]);
    let fix = repo.commit("readme.md", "Fix readme");
    repo.clock += 60;
    repo.git(&[
        "merge",
        "--quiet",
        "--no-ff",
        "feature",
        "-m",
        "Merge feature\n\nWith a body.",
    ]);
    let merge = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["tag", "-a", "v1.0", "-m", "Release 1.0"]);

    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    let ids: Vec<&str> = snapshot.commits.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(
        ids,
        vec![
            merge.as_str(),
            fix.as_str(),
            feature.as_str(),
            root.as_str()
        ]
    );
    assert_eq!(snapshot.head_branch.as_deref(), Some("main"));
    assert_eq!(snapshot.head_commit.as_deref(), Some(merge.as_str()));
    assert_eq!(snapshot.lane_count, 2);
    assert!(!snapshot.truncated);

    let top = &snapshot.commits[0];
    assert_eq!(top.summary, "Merge feature");
    assert_eq!(top.author_name, "Test Author");
    assert_eq!(top.parents, vec![fix.clone(), feature.clone()]);
    let labels: Vec<(&str, RefKind, bool)> = top
        .refs
        .iter()
        .map(|r| (r.name.as_str(), r.kind, r.current))
        .collect();
    assert_eq!(
        labels,
        vec![
            ("main", RefKind::Branch, true),
            ("v1.0", RefKind::Tag, false)
        ]
    );
    assert_eq!(snapshot.commits[2].refs[0].name, "feature");
    assert!(!snapshot.commits[2].refs[0].current);
    assert_eq!(snapshot.commits[2].graph.column, 1);

    let details = repo::details(repo.path(), &merge).unwrap();
    assert_eq!(details.summary, "Merge feature");
    assert_eq!(details.body, "With a body.");
    assert_eq!(details.committer.email, "committer@example.com");
    let files: Vec<(&str, FileStatus)> = details
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.status))
        .collect();
    assert_eq!(files, vec![("feature.txt", FileStatus::Added)]);

    let details = repo::details(repo.path(), &fix).unwrap();
    let files: Vec<(&str, FileStatus)> = details
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.status))
        .collect();
    assert_eq!(files, vec![("readme.md", FileStatus::Modified)]);
}

#[test]
fn children_come_before_parents_even_with_skewed_clocks() {
    let mut repo = TempRepo::new("skew");
    repo.commit("a.txt", "First");
    let parent = repo.commit("b.txt", "Second");
    // A commit dated a day before its parent.
    std::fs::write(repo.path().join("c.txt"), "third").unwrap();
    repo.git(&["add", "c.txt"]);
    repo.git_at(&["commit", "--quiet", "-m", "Third"], repo.clock - 86_400);
    let child = repo.git(&["rev-parse", "HEAD"]);

    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    let child_row = snapshot.commits.iter().position(|c| c.id == child).unwrap();
    let parent_row = snapshot
        .commits
        .iter()
        .position(|c| c.id == parent)
        .unwrap();
    assert!(child_row < parent_row);
}

#[test]
fn respects_the_commit_limit() {
    let mut repo = TempRepo::new("limit");
    for i in 0..5 {
        repo.commit("file.txt", &format!("Commit {i}"));
    }
    let snapshot = repo::load(repo.path(), 3, true).unwrap();
    assert_eq!(snapshot.commits.len(), 3);
    assert!(snapshot.truncated);
    assert_eq!(snapshot.commits[0].summary, "Commit 4");
}

#[test]
fn opens_from_a_subdirectory_and_handles_detached_head() {
    let mut repo = TempRepo::new("detached");
    let first = repo.commit("a.txt", "First");
    repo.commit("a.txt", "Second");
    repo.git(&["checkout", "--quiet", "--detach", &first]);
    std::fs::create_dir_all(repo.path().join("nested/dir")).unwrap();

    let snapshot = repo::load(&repo.path().join("nested/dir"), 100, true).unwrap();
    assert_eq!(snapshot.head_branch, None);
    let head_row = snapshot.commits.iter().find(|c| c.id == first).unwrap();
    assert!(head_row.refs.iter().any(|r| r.kind == RefKind::Head));
}

#[test]
fn reports_folders_that_are_not_repositories() {
    let dir =
        std::env::temp_dir().join(format!("tributary-test-{}-not-a-repo", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let error = repo::load(&dir, 100, true).unwrap_err();
    assert!(matches!(error, Error::NotARepository { .. }), "{error}");
    let _ = std::fs::remove_dir_all(&dir);
}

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

/// The row of commit or stash `id`.
fn row<'a>(snapshot: &'a RepoSnapshot, id: &str) -> &'a CommitRow {
    snapshot
        .commits
        .iter()
        .find(|row| row.id == id)
        .unwrap_or_else(|| panic!("{id} isn't a row"))
}

/// The position of `id` among the rows.
fn position(snapshot: &RepoSnapshot, id: &str) -> usize {
    snapshot
        .commits
        .iter()
        .position(|row| row.id == id)
        .unwrap_or_else(|| panic!("{id} isn't a row"))
}

/// Whether the graph draws a line from `child`'s row into `parent`'s node.
fn drawn_into(snapshot: &RepoSnapshot, child: &str, parent: &str) -> bool {
    let child = position(snapshot, child) as u32;
    row(snapshot, parent)
        .graph
        .lines
        .iter()
        .any(|line| line.kind == LineKind::Top && line.children.contains(&child))
}

/// The labels of the stashes that aren't rows, with what each was made from.
fn unlisted_stashes(snapshot: &RepoSnapshot) -> Vec<(String, String, Vec<String>)> {
    snapshot
        .unlisted
        .iter()
        .filter(|row| row.kind == RowKind::Stash)
        .flat_map(|row| {
            row.refs
                .iter()
                .map(|label| (label.name.clone(), row.id.clone(), row.parents.clone()))
        })
        .collect()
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

#[test]
fn loads_only_the_checked_out_branch() {
    let mut repo = TempRepo::new("first-parent");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("b.txt", "feature work");
    repo.git(&["switch", "--quiet", "--create", "unrelated", "main"]);
    repo.commit("d.txt", "elsewhere");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("c.txt", "main work");
    repo.git(&["merge", "--quiet", "--no-ff", "--no-edit", "feature"]);

    let all = repo::load(repo.path(), 100, false).unwrap();
    assert_eq!(all.commits.len(), 5);
    let options = LoadOptions {
        limit: 100,
        include_status: false,
        first_parent: true,
        ..LoadOptions::default()
    };
    let own = repo::load_with(repo.path(), options).unwrap();
    let summaries: Vec<&str> = own.commits.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(
        summaries,
        vec!["Merge branch 'feature'", "main work", "base"]
    );
    assert!(own.first_parent);
    assert_eq!(own.lane_count, 1, "a straight line");
    assert_eq!(
        own.commits[0].parents.len(),
        2,
        "the merge still knows both parents"
    );
}

#[test]
fn loads_only_the_commits_that_changed_a_file() {
    let mut repo = TempRepo::new("only-a-file");
    with_identity(&repo);
    std::fs::create_dir(repo.path().join("lib")).unwrap();
    let add = repo.commit("lib/store.txt", "add store");
    repo.commit("readme.txt", "readme");
    repo.git(&["switch", "--quiet", "--create", "fix"]);
    let fix = repo.commit("lib/store.txt", "fix store");
    repo.git(&["switch", "--quiet", "main"]);
    repo.git(&["merge", "--quiet", "--no-ff", "--no-edit", "fix"]);
    repo.commit("readme.txt", "docs");
    repo.git(&["tag", "v1"]);
    let batch = repo.commit("lib/store.txt", "batch store");
    let docs = repo.commit("readme.txt", "more docs");
    repo.git(&["switch", "--quiet", "--create", "cache"]);
    let cache = repo.commit("lib/store.txt", "cache store");
    repo.git(&["switch", "--quiet", "main"]);
    std::fs::write(repo.path().join("readme.txt"), "stashed").unwrap();
    repo.git(&["stash", "--quiet"]);

    let only = |path: &str, include_status: bool| {
        repo::load_with(
            repo.path(),
            LoadOptions {
                include_status,
                paths: vec![path.to_owned()],
                ..options(100)
            },
        )
        .unwrap()
    };
    let snapshot = only("lib/store.txt", false);
    let ids: Vec<&str> = snapshot.commits.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(
        ids,
        vec![&cache, &batch, &fix, &add],
        "the merge only brought fix's change"
    );
    assert_eq!(snapshot.paths, vec!["lib/store.txt"]);
    assert_eq!(
        snapshot.lane_count, 1,
        "each joined to the one before that changed it"
    );
    assert_eq!(
        snapshot.commits[0].parents,
        vec![docs],
        "its real parent is kept"
    );
    let labels =
        |row: &repo::CommitRow| row.refs.iter().map(|r| r.name.clone()).collect::<Vec<_>>();
    assert_eq!(labels(&snapshot.commits[0]), vec!["cache"]);
    assert_eq!(labels(&snapshot.commits[2]), vec!["fix"]);
    // What isn't a row is still listed, where it really points.
    let unlisted: Vec<(String, &str)> = snapshot
        .unlisted
        .iter()
        .flat_map(|row| {
            row.refs
                .iter()
                .map(move |r| (r.name.clone(), row.id.as_str()))
        })
        .collect();
    let main = head(&repo);
    assert!(
        unlisted.contains(&("main".to_owned(), main.as_str())),
        "{unlisted:?}"
    );
    assert!(
        unlisted.iter().any(|(name, _)| name == "v1"),
        "{unlisted:?}"
    );
    let stash = snapshot
        .unlisted
        .iter()
        .find(|row| row.kind == RowKind::Stash)
        .expect("the stash");
    assert_eq!(labels(stash), vec!["stash@{0}"]);
    assert!(snapshot.unlisted.iter().all(|row| {
        row.refs
            .iter()
            .all(|r| r.kind != RefKind::Branch || r.name != "cache")
    }));

    // A folder: the same commits.
    let folder = only("lib", false);
    assert_eq!(folder.commits.len(), 4);

    // Uncommitted changes are a row only when they're to the file.
    std::fs::write(repo.path().join("readme.txt"), "elsewhere").unwrap();
    let elsewhere = only("lib/store.txt", true);
    assert!(elsewhere.worktree.is_some());
    assert_eq!(elsewhere.commits[0].kind, RowKind::Commit);
    std::fs::write(repo.path().join("lib/store.txt"), "changed").unwrap();
    let changed = only("lib/store.txt", true);
    assert_eq!(changed.commits[0].kind, RowKind::Worktree);
    assert_eq!(changed.commits.len(), 5);

    // Without paths, everything as before.
    let all = repo::load(repo.path(), 100, false).unwrap();
    assert!(all.paths.is_empty() && all.unlisted.is_empty());
    assert_eq!(
        all.commits
            .iter()
            .filter(|c| c.kind == RowKind::Commit)
            .count(),
        8
    );
}

#[test]
fn loads_only_the_commits_a_search_found() {
    let mut repo = TempRepo::new("only-matches");
    with_identity(&repo);
    std::fs::create_dir(repo.path().join("sync")).unwrap();
    repo.commit("a.txt", "base");
    let client = repo.commit("sync/client.txt", "sync client");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    let retry = repo.commit("sync/retry.txt", "sync retry");
    repo.commit("docs.txt", "docs");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("readme.txt", "readme");
    let deletes = repo.commit("sync/deletes.txt", "sync deletes");
    repo.git(&["merge", "--quiet", "--no-ff", "--no-edit", "feature"]);
    repo.git(&["tag", "v1"]);
    std::fs::write(repo.path().join("readme.txt"), "stashed").unwrap();
    repo.git(&["stash", "--quiet"]);
    std::fs::write(repo.path().join("a.txt"), "uncommitted").unwrap();

    let load = |only: &[&str], change: fn(&mut LoadOptions)| {
        let mut options = LoadOptions {
            include_status: true,
            only: only.iter().map(|id| (*id).to_owned()).collect(),
            ..options(100)
        };
        change(&mut options);
        repo::load_with(repo.path(), options).unwrap()
    };
    fn ids(snapshot: &repo::RepoSnapshot) -> Vec<&str> {
        snapshot.commits.iter().map(|c| c.id.as_str()).collect()
    }

    let found = [deletes.as_str(), retry.as_str(), client.as_str()];
    let snapshot = load(&found, |_| {});
    assert_eq!(
        ids(&snapshot),
        vec![&deletes, &retry, &client],
        "only them, newest first"
    );
    assert_eq!(snapshot.only, found, "what was asked for, as it was asked");
    assert!(
        snapshot.commits.iter().all(|c| c.kind == RowKind::Commit),
        "no stash or uncommitted changes rows"
    );
    assert!(
        snapshot.worktree.is_some(),
        "the uncommitted changes are still read"
    );
    assert_eq!(
        snapshot.lane_count, 2,
        "both join the one before them: one line from each"
    );
    assert_eq!(
        snapshot.commits[0].parents.len(),
        1,
        "its real parent is kept"
    );
    assert!(!snapshot.truncated);
    // What isn't a row is still listed, where it really points.
    let unlisted: Vec<String> = snapshot
        .unlisted
        .iter()
        .flat_map(|row| row.refs.iter().map(|r| r.name.clone()))
        .collect();
    for name in ["main", "feature", "v1", "stash@{0}"] {
        assert!(unlisted.contains(&name.to_owned()), "{name}: {unlisted:?}");
    }

    // In the order git found them, or any other: the same.
    let reordered = load(&[client.as_str(), deletes.as_str(), retry.as_str()], |_| {});
    assert_eq!(ids(&reordered), ids(&snapshot));

    // Ids that aren't commits here are left out.
    let unknown = "0123456789012345678901234567890123456789";
    let some = load(&[client.as_str(), unknown, "not an id"], |_| {});
    assert_eq!(ids(&some), vec![&client]);

    // At most the limit, newest first.
    let limited = load(&found, |options| options.limit = 2);
    assert_eq!(ids(&limited), vec![&deletes, &retry]);
    assert!(limited.truncated);

    // Only the checked-out branch's own history: retry is on the branch merged in.
    let own = load(&found, |options| options.first_parent = true);
    assert_eq!(ids(&own), vec![&deletes, &client]);
    assert_eq!(own.lane_count, 1, "a straight line");

    // With a folder's history too: the matches among the commits that changed it.
    let folder = load(&[deletes.as_str(), retry.as_str()], |options| {
        options.paths = vec!["sync".into()]
    });
    assert_eq!(ids(&folder), vec![&deletes, &retry]);
    assert_eq!(folder.paths, vec!["sync"]);

    // Without them, everything as before.
    let all = load(&[], |_| {});
    assert!(all.only.is_empty() && all.unlisted.is_empty());
    assert_eq!(all.commits[0].kind, RowKind::Worktree);
}

#[test]
fn hides_and_solos_branches() {
    let mut repo = TempRepo::new("hide");
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("b.txt", "feature work");
    repo.git(&["tag", "v1"]);
    repo.git(&["switch", "--quiet", "--create", "old", "main"]);
    repo.commit("c.txt", "old work");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("d.txt", "main work");

    let summaries = |snapshot: &repo::RepoSnapshot| -> Vec<String> {
        snapshot.commits.iter().map(|c| c.summary.clone()).collect()
    };
    let labels = |snapshot: &repo::RepoSnapshot| -> Vec<String> {
        let mut names: Vec<String> = snapshot
            .commits
            .iter()
            .flat_map(|c| c.refs.iter().map(|r| r.name.clone()))
            .collect();
        names.sort();
        names
    };

    let hidden = repo::load_with(
        repo.path(),
        LoadOptions {
            hidden: vec!["refs/heads/old".into(), "refs/heads/main".into()],
            ..options(100)
        },
    )
    .unwrap();
    assert!(!summaries(&hidden).contains(&"old work".to_owned()));
    assert_eq!(
        labels(&hidden),
        vec!["feature", "main", "v1"],
        "the checked-out branch stays"
    );
    assert_eq!(hidden.hidden_refs.len(), 1);
    assert_eq!(hidden.hidden_refs[0].name, "old");
    assert_eq!(hidden.hidden_refs[0].kind, RefKind::Branch);

    let solo = repo::load_with(
        repo.path(),
        LoadOptions {
            solo: vec!["refs/heads/feature".into()],
            ..options(100)
        },
    )
    .unwrap();
    assert_eq!(
        summaries(&solo),
        vec!["main work", "feature work", "base"],
        "the soloed branch and the checked-out one"
    );
    assert_eq!(labels(&solo), vec!["feature", "main"]);
    let hidden_names: Vec<&str> = solo.hidden_refs.iter().map(|r| r.name.as_str()).collect();
    assert_eq!(hidden_names, vec!["old", "v1"]);
}

#[test]
fn reports_commit_times_identity_links_and_fetch_time() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("links-remote.git");
    let mut repo = TempRepo::new("links");
    with_identity(&repo);
    repo.git(&["remote", "add", "origin", remote.url()]);
    repo.commit("a.txt", "First");
    repo.git(&["push", "--quiet", "origin", "main"]);

    let before = repo::load(repo.path(), 100, false).unwrap();
    assert_eq!(before.last_fetched, None);
    assert!(
        before.web_remotes.is_empty(),
        "a local path has no web page"
    );
    let user = before.user.as_ref().unwrap();
    assert_eq!(user.email.as_deref(), Some("committer@example.com"));
    assert_eq!(before.commits[0].commit_time, before.commits[0].time);

    run(
        &repo,
        Action::Fetch {
            background: false,
            update_others: false,
        },
    )
    .unwrap();
    repo.git(&[
        "remote",
        "set-url",
        "origin",
        "git@github.com:owner/repo.git",
    ]);
    let after = repo::load(repo.path(), 100, false).unwrap();
    assert!(after.last_fetched.is_some());
    assert_eq!(after.web_remotes.len(), 1);
    assert_eq!(after.web_remotes[0].name, "origin");
    assert_eq!(after.web_remotes[0].url, "https://github.com/owner/repo");
}

#[test]
fn lists_what_moved_head_and_what_arrived_on_branches() {
    let mut repo = TempRepo::new("reflog");
    with_identity(&repo);
    let first = repo.commit("a.txt", "First");
    let lost = repo.commit("b.txt", "Soon lost");
    repo.git(&["reset", "--quiet", "--hard", &first]);

    let entries = repo::reflog(repo.path(), 10).unwrap();
    assert!(
        entries[0].message.starts_with("reset: moving to"),
        "{:?}",
        entries[0]
    );
    assert_eq!(entries[0].previous.as_deref(), Some(lost.as_str()));
    assert!(
        entries
            .iter()
            .any(|entry| entry.id == lost && entry.summary == "Soon lost")
    );
    assert_eq!(repo::reflog(repo.path(), 1).unwrap().len(), 1);

    // Commits between two points, for "new commits" notices.
    let mut other = TempRepo::new("reflog-between");
    with_identity(&other);
    let start = other.commit("a.txt", "Start");
    other.commit("b.txt", "One");
    other.commit("c.txt", "Two");
    let end = head(&other);
    let news = repo::commits_between(other.path(), &start, &end).unwrap();
    assert_eq!(news.count, 2);
    assert_eq!(news.authors, vec!["Test Author"]);
}

#[test]
fn reports_where_remote_branches_are() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("state-remote.git");
    let mut alice = TempRepo::new("state-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    let tip = alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);
    let state = repo::remote_state(alice.path()).unwrap();
    assert_eq!(state.tips.get("origin/main"), Some(&tip));
    assert_eq!(state.upstream.as_deref(), Some("origin/main"));
    assert_eq!(state.remotes, vec!["origin"]);
}

#[test]
fn lists_the_commits_that_changed_a_file_or_folder() {
    let mut repo = TempRepo::new("history");
    with_identity(&repo);
    std::fs::create_dir_all(repo.path().join("Content")).unwrap();
    let first = repo.commit("Content/hero.txt", "Hero v1");
    let readme = repo.commit("readme.txt", "Readme");
    let second = repo.commit("Content/hero.txt", "Hero v2");
    repo.git(&["mv", "Content/hero.txt", "Content/main-hero.txt"]);
    repo.git(&["commit", "--quiet", "-m", "Rename the hero"]);
    let renamed = head(&repo);
    // A change on another branch counts too: the graph shows every branch.
    repo.git(&["switch", "--quiet", "--create", "side"]);
    let side = repo.commit("Content/main-hero.txt", "Hero on a side branch");
    repo.git(&["switch", "--quiet", "main"]);

    let history = actions::file_history(repo.path(), "Content/main-hero.txt").unwrap();
    assert!(!history.folder);
    assert_eq!(
        history.ids,
        vec![side.clone(), renamed.clone(), second.clone(), first.clone()]
    );
    assert_eq!(
        history.names,
        vec!["Content/main-hero.txt", "Content/hero.txt"]
    );

    let folder = actions::file_history(repo.path(), "Content").unwrap();
    assert!(folder.folder);
    assert_eq!(folder.path, "Content");
    assert_eq!(folder.ids, vec![side, renamed, second, first]);

    // An absolute path inside the repository, as a file picker gives it.
    let absolute = repo.path().join("readme.txt");
    let history = actions::file_history(repo.path(), absolute.to_str().unwrap()).unwrap();
    assert_eq!(history.path, "readme.txt");
    assert_eq!(history.ids, vec![readme]);

    // Names are taken literally, not as patterns.
    assert!(
        actions::file_history(repo.path(), "Content/*.txt")
            .unwrap()
            .ids
            .is_empty()
    );
    let outside = std::env::temp_dir().join("somewhere-else.txt");
    assert!(actions::file_history(repo.path(), outside.to_str().unwrap()).is_err());
    assert!(actions::file_history(repo.path(), "../elsewhere").is_err());
}

#[test]
fn shows_who_changed_each_line() {
    let repo = TempRepo::new("blame");
    std::fs::write(repo.path().join("notes.txt"), "one\ntwo\n").unwrap();
    repo.git(&["add", "notes.txt"]);
    repo.git(&["commit", "-qm", "First notes"]);
    let first = repo.git(&["rev-parse", "HEAD"]);
    std::fs::write(repo.path().join("notes.txt"), "one\nTWO\nthree\n").unwrap();
    repo.git(&["commit", "-qam", "Shout the second note"]);
    let second = repo.git(&["rev-parse", "HEAD"]);
    std::fs::write(repo.path().join("notes.txt"), "one\nTWO\nthree\nfour\n").unwrap();

    let blame = tributary_lib::actions::blame(repo.path(), "notes.txt", None).unwrap();
    let who: Vec<(&str, Option<&str>)> = blame
        .lines
        .iter()
        .map(|line| (line.text.as_str(), blame.commits[line.commit].id.as_deref()))
        .collect();
    assert_eq!(
        who,
        [
            ("one", Some(first.as_str())),
            ("TWO", Some(second.as_str())),
            ("three", Some(second.as_str())),
            // Not committed yet.
            ("four", None),
        ]
    );
    let shout = &blame.commits[blame.lines[1].commit];
    assert_eq!(shout.summary, "Shout the second note");
    assert_eq!(shout.author, "Test Author");
    // Before that change: the version it changed, at the first commit.
    assert_eq!(shout.previous.as_deref(), Some(first.as_str()));
    assert_eq!(shout.previous_name.as_deref(), Some("notes.txt"));
    let first_commit = &blame.commits[blame.lines[0].commit];
    assert_eq!(
        first_commit.previous, None,
        "the first commit added the file"
    );

    // As it was at the first commit.
    let then = tributary_lib::actions::blame(repo.path(), "notes.txt", Some(&first)).unwrap();
    assert_eq!(then.lines.len(), 2);
    assert_eq!(then.commits.len(), 1);
    assert!(tributary_lib::actions::blame(repo.path(), "missing.txt", None).is_err());
}

#[test]
fn finds_a_commit_by_id_branch_tag_or_day() {
    use tributary_lib::actions::find_commit;
    let repo = TempRepo::new("goto");
    // Days apart: 2026-03-01, 2026-03-02 and 2026-03-03, at noon (UTC).
    let noon = |day: i64| 1_772_366_400 + day * 86_400;
    std::fs::write(repo.path().join("notes.txt"), "one\n").unwrap();
    repo.git_at(&["add", "-A"], noon(0));
    repo.git_at(&["commit", "-qm", "First"], noon(0));
    let first = repo.git(&["rev-parse", "HEAD"]);
    repo.git_at(&["tag", "v1.0"], noon(0));
    std::fs::write(repo.path().join("notes.txt"), "two\n").unwrap();
    repo.git_at(&["commit", "-qam", "Second"], noon(1));
    let second = repo.git(&["rev-parse", "HEAD"]);
    repo.git_at(&["switch", "-q", "-c", "feature"], noon(1));
    std::fs::write(repo.path().join("notes.txt"), "three\n").unwrap();
    repo.git_at(&["commit", "-qam", "Third"], noon(2));
    let third = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["switch", "-q", "main"]);

    let find = |query: &str| find_commit(repo.path(), query).unwrap();
    assert_eq!(find(&first), Some(first.clone()));
    assert_eq!(find(&second[..8]), Some(second.clone()));
    assert_eq!(find(" feature "), Some(third.clone()));
    // A tag names its commit.
    assert_eq!(find("v1.0"), Some(first.clone()));
    assert_eq!(find("main~1"), Some(first.clone()));
    // A day: the newest commit in any branch by its end, a branch that isn't checked out too.
    assert_eq!(find("2026-03-02"), Some(second));
    assert_eq!(find("2026-03-03"), Some(third));
    assert_eq!(find("2026-02-01"), None);
    assert_eq!(find("no-such-branch"), None);
    assert_eq!(find(""), None);
    // Never read as an option.
    assert_eq!(find("--all"), None);
}

#[test]
fn searches_history_by_file_and_by_code() {
    use tributary_lib::actions::{SearchMode, search_commits};
    let repo = TempRepo::new("search");
    std::fs::create_dir_all(repo.path().join("src/Store")).unwrap();
    std::fs::write(
        repo.path().join("src/Store/notes.ts"),
        "export const LIMIT = 10;\n",
    )
    .unwrap();
    std::fs::write(repo.path().join("README.md"), "Notes\n").unwrap();
    repo.git(&["add", "-A"]);
    repo.git(&["commit", "-qm", "Start"]);
    let start = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["switch", "-q", "-c", "feature"]);
    std::fs::write(
        repo.path().join("src/Store/notes.ts"),
        "export const LIMIT = 500;\n",
    )
    .unwrap();
    repo.git(&["commit", "-qam", "Bigger pages"]);
    let bigger = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["switch", "-q", "main"]);
    std::fs::write(repo.path().join("README.md"), "Notes, faster\n").unwrap();
    repo.git(&["commit", "-qam", "Readme"]);

    // Any branch, any case, anywhere in the path.
    let found = search_commits(repo.path(), SearchMode::Files, "store/NOTES").unwrap();
    assert_eq!(found.ids, [bigger.clone(), start.clone()]);
    let patterns = search_commits(repo.path(), SearchMode::Files, "*.md").unwrap();
    assert_eq!(patterns.ids.len(), 2);
    // Where "LIMIT = 500" came in.
    let code = search_commits(repo.path(), SearchMode::Code, "LIMIT = 500").unwrap();
    assert_eq!(code.ids, [bigger]);
    assert!(
        search_commits(repo.path(), SearchMode::Code, "")
            .unwrap()
            .ids
            .is_empty()
    );
    assert!(
        search_commits(repo.path(), SearchMode::Code, "--all")
            .unwrap()
            .ids
            .is_empty()
    );
}

#[test]
fn searches_history_for_a_list_of_ticket_ids() {
    use tributary_lib::actions::{SearchMode, search_commits, search_overview};
    let mut repo = TempRepo::new("search-list");
    let round = repo.commit("a.txt", "BILL-142 Round invoice totals");
    let slow = repo.commit("b.txt", "Log slow queries\n\nFor BILL-1423.");
    let refunds = repo.commit("c.txt", "Add refunds\n\nRefs bill-153, and #7.");
    let export = repo.commit("d.txt", "(BILL-142) Round exported totals too");

    // Any of them, as a whole id, in any line of the message.
    let found = search_commits(
        repo.path(),
        SearchMode::Messages,
        "BILL-142, BILL-153 BILL-170;#7",
    )
    .unwrap();
    assert_eq!(found.ids, [export.clone(), refunds.clone(), round.clone()]);
    let listed: Vec<(&str, Vec<&str>)> = found
        .listed
        .as_ref()
        .unwrap()
        .iter()
        .map(|each| {
            (
                each.id.as_str(),
                each.commits.iter().map(String::as_str).collect(),
            )
        })
        .collect();
    assert_eq!(
        listed,
        [
            ("BILL-142", vec![export.as_str(), round.as_str()]),
            ("BILL-153", vec![refunds.as_str()]),
            ("BILL-170", vec![]),
            ("#7", vec![refunds.as_str()]),
        ]
    );
    // Everything at once finds them the same way.
    let overview = search_overview(repo.path(), "BILL-142 BILL-153").unwrap();
    assert_eq!(
        overview.messages.ids,
        [export.clone(), refunds, round.clone()]
    );
    assert!(overview.messages.listed.is_some());

    // One id is looked for as it's typed, so it finds longer ones too.
    let one = search_commits(repo.path(), SearchMode::Messages, "BILL-142").unwrap();
    assert_eq!(one.ids, [export.clone(), slow.clone(), round.clone()]);
    assert!(one.listed.is_none());

    // Anything else is searched for as before: an id among other words, a phrase, and the
    // other kinds, which never read a list.
    let phrase = search_commits(repo.path(), SearchMode::Messages, "BILL-142 Round").unwrap();
    assert_eq!(phrase.ids, [round]);
    assert!(phrase.listed.is_none());
    let words = search_commits(repo.path(), SearchMode::Messages, "round exported").unwrap();
    assert_eq!(words.ids, [export]);
    let text = search_overview(repo.path(), "slow queries").unwrap();
    assert_eq!(text.messages.ids, [slow]);
    assert!(text.messages.listed.is_none());
    for mode in [
        SearchMode::Authors,
        SearchMode::Files,
        SearchMode::Code,
        SearchMode::Hashes,
    ] {
        let other = search_commits(repo.path(), mode, "BILL-142 BILL-153").unwrap();
        assert!(other.ids.is_empty(), "{mode:?} found {:?}", other.ids);
        assert!(other.listed.is_none());
    }
    let author = search_commits(repo.path(), SearchMode::Authors, "test author").unwrap();
    assert_eq!(author.ids.len(), 4);
}

#[test]
fn searches_history_by_message_author_and_id_and_all_at_once() {
    use tributary_lib::actions::{SearchMode, search_commits, search_overview};
    let repo = TempRepo::new("search-all");
    const MAYA: &str = "--author=Maya Chen <maya@example.com>";
    let commit = |file: &str, message: &str, author: &str| {
        let path = repo.path().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, message).unwrap();
        repo.git(&["add", "-A"]);
        repo.git(&["commit", "-q", author, "-m", message]);
        repo.git(&["rev-parse", "HEAD"])
    };
    commit("notes.md", "Start the notes", MAYA);
    let pdf = commit(
        "src/export/pdf.ts",
        "Print notebooks\n\nExport them as PDFs, for sharing.",
        MAYA,
    );
    repo.git(&["switch", "-q", "-c", "feature"]);
    let tidy = commit(
        "notes.md",
        "Tidy the notes",
        "--author=Sam Okafor <sam@example.com>",
    );

    // Any line of the message, any case, in any branch.
    let messages = search_commits(repo.path(), SearchMode::Messages, "export them").unwrap();
    assert_eq!(messages.ids, std::slice::from_ref(&pdf));
    assert_eq!(messages.commits[0].summary, "Print notebooks");
    assert_eq!(messages.commits[0].author, "Maya Chen");
    // Not a pattern: the text as it is.
    assert!(
        search_commits(repo.path(), SearchMode::Messages, "no.es")
            .unwrap()
            .ids
            .is_empty()
    );
    let authors = search_commits(repo.path(), SearchMode::Authors, "SAM@").unwrap();
    assert_eq!(authors.ids, std::slice::from_ref(&tidy));
    let ids = search_commits(repo.path(), SearchMode::Hashes, &tidy[..7]).unwrap();
    assert_eq!(ids.ids, std::slice::from_ref(&tidy));
    assert!(
        search_commits(repo.path(), SearchMode::Hashes, "notes")
            .unwrap()
            .ids
            .is_empty()
    );

    let overview = search_overview(repo.path(), "export").unwrap();
    assert_eq!(overview.messages.ids, std::slice::from_ref(&pdf));
    assert_eq!(overview.files.len(), 1);
    assert_eq!(overview.files[0].path, "src/export/pdf.ts");
    assert_eq!(overview.files[0].commits, 1);
    assert_eq!(overview.file_commits.ids, [pdf]);
    assert!(overview.authors.is_empty() && overview.hashes.ids.is_empty());
    let people = search_overview(repo.path(), "example.com").unwrap();
    let names: Vec<(&str, usize)> = people
        .authors
        .iter()
        .map(|author| (author.name.as_str(), author.commits))
        .collect();
    assert_eq!(names, [("Maya Chen", 2), ("Sam Okafor", 1)]);
}
