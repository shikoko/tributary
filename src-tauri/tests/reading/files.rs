//! A file's or folder's history, and who changed each line.

use super::*;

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
