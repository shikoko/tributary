//! Rebasing through conflicts, and resolving them by keeping one side or with text
//! worked out in the app.

use super::*;

#[test]
fn rebases_and_handles_conflicts() {
    let mut repo = TempRepo::new("rebase");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("b.txt", "feature work");
    repo.git(&["switch", "--quiet", "main"]);
    let main = repo.commit("c.txt", "main work");
    repo.git(&["switch", "--quiet", "feature"]);

    assert_eq!(
        run(
            &repo,
            Action::Rebase {
                onto: "main".into()
            }
        )
        .unwrap(),
        "Rebased feature onto main"
    );
    assert_eq!(repo.git(&["rev-parse", "HEAD~1"]), main);

    // A conflicting commit: abort puts everything back, skip leaves the commit out.
    repo.commit("c.txt", "feature changes c too");
    repo.git(&["switch", "--quiet", "main"]);
    let main = repo.commit("c.txt", "main changes c");
    repo.git(&["switch", "--quiet", "feature"]);
    let before = head(&repo);
    run(
        &repo,
        Action::Rebase {
            onto: "main".into(),
        },
    )
    .unwrap_err();
    let snapshot = repo::load(repo.path(), 100, false).unwrap();
    let operation = snapshot.operation.unwrap();
    assert_eq!(operation.kind, OperationKind::Rebase);
    assert_eq!(operation.branch.as_deref(), Some("feature"));
    run(&repo, Action::AbortOperation).unwrap();
    assert_eq!(head(&repo), before);

    run(
        &repo,
        Action::Rebase {
            onto: "main".into(),
        },
    )
    .unwrap_err();
    run(&repo, Action::SkipCommit).unwrap();
    assert!(
        repo::load(repo.path(), 100, false)
            .unwrap()
            .operation
            .is_none()
    );
    assert_eq!(
        repo.git(&["rev-parse", "HEAD~1"]),
        main,
        "the other commit was kept"
    );
}

#[test]
fn resolves_conflicts_by_keeping_one_side() {
    let mut repo = TempRepo::new("resolve");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    // An asset both sides changed, and a file main deleted while the feature changed it.
    std::fs::write(repo.path().join("hero.uasset"), [0u8, 1, 2, 3]).unwrap();
    std::fs::write(repo.path().join("gone.txt"), "base").unwrap();
    repo.git(&["add", "."]);
    repo.git(&["commit", "--quiet", "-m", "Assets"]);
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    std::fs::write(repo.path().join("a.txt"), "feature").unwrap();
    std::fs::write(repo.path().join("hero.uasset"), [0u8, 9, 9, 9]).unwrap();
    std::fs::write(repo.path().join("gone.txt"), "feature edit").unwrap();
    repo.git(&["commit", "--quiet", "-am", "Feature edits"]);
    repo.git(&["switch", "--quiet", "main"]);
    std::fs::write(repo.path().join("a.txt"), "main").unwrap();
    std::fs::write(repo.path().join("hero.uasset"), [0u8, 5, 5, 5]).unwrap();
    repo.git(&["rm", "--quiet", "gone.txt"]);
    repo.git(&["commit", "--quiet", "-am", "Main edits"]);

    run(
        &repo,
        Action::Merge {
            target: "feature".into(),
            mode: MergeMode::Default,
        },
    )
    .unwrap_err();
    let operation = repo::load(repo.path(), 100, false)
        .unwrap()
        .operation
        .unwrap();
    assert_eq!(operation.mine.as_deref(), Some("main"));
    assert_eq!(operation.theirs.as_deref(), Some("feature"));
    // Including the file main deleted, which git leaves in the working tree.
    let status = repo::load(repo.path(), 100, true)
        .unwrap()
        .worktree
        .unwrap();
    assert_eq!(
        files(&status.unstaged),
        vec![
            ("a.txt", FileStatus::Conflicted),
            ("gone.txt", FileStatus::Conflicted),
            ("hero.uasset", FileStatus::Conflicted)
        ]
    );

    let resolve = |paths: &[&str], keep| {
        run(
            &repo,
            Action::ResolveConflicts {
                paths: paths.iter().map(|path| (*path).to_owned()).collect(),
                keep,
            },
        )
    };
    assert_eq!(
        resolve(&["hero.uasset"], Side::Mine).unwrap(),
        "Kept your version of hero.uasset"
    );
    assert_eq!(
        std::fs::read(repo.path().join("hero.uasset")).unwrap(),
        [0u8, 5, 5, 5]
    );
    assert_eq!(
        resolve(&["a.txt"], Side::Theirs).unwrap(),
        "Took their version of a.txt"
    );
    assert_eq!(read(&repo, "a.txt"), "feature");
    // Main deleted gone.txt, so keeping main's version deletes it.
    resolve(&["gone.txt"], Side::Mine).unwrap();
    assert!(!repo.path().join("gone.txt").exists());

    let status = repo::load(repo.path(), 100, true)
        .unwrap()
        .worktree
        .unwrap();
    assert!(
        status
            .unstaged
            .iter()
            .all(|file| file.status != FileStatus::Conflicted),
        "{status:?}"
    );
    assert_eq!(
        resolve(&["a.txt"], Side::Mine).unwrap_err(),
        "a.txt has no conflicts left."
    );

    // Undo puts the conflicts back, deleted file included.
    run(
        &repo,
        Action::RecreateConflicts {
            paths: vec!["a.txt".into(), "hero.uasset".into(), "gone.txt".into()],
        },
    )
    .unwrap();
    let status = repo::load(repo.path(), 100, true)
        .unwrap()
        .worktree
        .unwrap();
    let conflicted: Vec<_> = status
        .unstaged
        .iter()
        .filter(|file| file.status == FileStatus::Conflicted)
        .map(|file| file.path.as_str())
        .collect();
    assert_eq!(conflicted, vec!["a.txt", "gone.txt", "hero.uasset"]);
    assert!(read(&repo, "a.txt").contains("<<<<<<<"));
    resolve(&["a.txt", "hero.uasset", "gone.txt"], Side::Theirs).unwrap();
    assert_eq!(read(&repo, "gone.txt"), "feature edit");
    run(&repo, Action::ContinueOperation).unwrap();
    assert_eq!(parents(&repo, "HEAD"), 2);
}

#[test]
fn keeping_your_version_during_a_rebase_keeps_the_rebased_branch() {
    let mut repo = TempRepo::new("resolve-rebase");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("a.txt", "feature");
    repo.git(&["switch", "--quiet", "main"]);
    let main = repo.commit("a.txt", "main");
    repo.git(&["switch", "--quiet", "feature"]);

    run(
        &repo,
        Action::Rebase {
            onto: "main".into(),
        },
    )
    .unwrap_err();
    let operation = repo::load(repo.path(), 100, false)
        .unwrap()
        .operation
        .unwrap();
    assert_eq!(operation.mine.as_deref(), Some("feature"));
    assert_eq!(operation.theirs.as_deref(), Some("main"));
    // In the file, main's lines come first: they're theirs.
    let conflict = actions::conflict_text(repo.path(), "a.txt").unwrap();
    assert!(conflict.theirs_first);
    let text = conflict.text.unwrap();
    assert!(text.find("main\n") < text.find("feature\n"), "{text}");

    // git calls the feature's side "theirs" while rebasing; "yours" is still the feature.
    run(
        &repo,
        Action::ResolveConflicts {
            paths: vec!["a.txt".into()],
            keep: Side::Mine,
        },
    )
    .unwrap();
    assert_eq!(read(&repo, "a.txt"), "feature");
    run(&repo, Action::ContinueOperation).unwrap();
    assert_eq!(repo.git(&["rev-parse", "HEAD^"]), main);
    assert_eq!(repo.git(&["show", "HEAD:a.txt"]), "feature");
}

#[test]
fn resolves_a_conflict_with_text_worked_out_in_the_app() {
    let mut repo = TempRepo::new("merge-text");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("a.txt", "feature");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("a.txt", "main");
    assert!(
        run(
            &repo,
            Action::Merge {
                target: "feature".into(),
                mode: MergeMode::Default,
            },
        )
        .is_err()
    );

    let conflict = actions::conflict_text(repo.path(), "a.txt").unwrap();
    assert!(!conflict.theirs_first);
    let text = conflict.text.expect("a text file");
    assert!(
        text.contains("<<<<<<< HEAD") && text.contains(">>>>>>> feature"),
        "{text}"
    );

    // Still with markers: refused.
    assert!(
        run(
            &repo,
            Action::ResolveWithText {
                file: "a.txt".into(),
                text: text.clone(),
            },
        )
        .is_err()
    );
    let message = run(
        &repo,
        Action::ResolveWithText {
            file: "a.txt".into(),
            text: "main and feature, together\n".into(),
        },
    )
    .unwrap();
    assert_eq!(message, "Resolved the conflicts in a.txt");
    assert_eq!(read(&repo, "a.txt"), "main and feature, together\n");
    assert!(repo.git(&["ls-files", "--unmerged"]).is_empty());
    // Not conflicted any more: nothing to resolve.
    assert!(
        run(
            &repo,
            Action::ResolveWithText {
                file: "a.txt".into(),
                text: "again\n".into(),
            },
        )
        .is_err()
    );

    // Undo: the conflict comes back.
    run(
        &repo,
        Action::RecreateConflicts {
            paths: vec!["a.txt".into()],
        },
    )
    .unwrap();
    assert!(read(&repo, "a.txt").contains("<<<<<<<"));
}
