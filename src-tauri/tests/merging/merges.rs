//! Merging, with and without a merge commit, stopping on conflicts, and checking a merge first.

use super::*;

#[test]
fn merges_branches() {
    let mut repo = TempRepo::new("merge-action");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("b.txt", "feature work");
    repo.git(&["switch", "--quiet", "main"]);
    repo.commit("c.txt", "main work");

    let message = run(
        &repo,
        Action::Merge {
            target: "feature".into(),
            mode: MergeMode::Default,
        },
    )
    .unwrap();
    assert_eq!(message, "Merged feature into main");
    assert_eq!(parents(&repo, "HEAD"), 2);
    assert!(repo.path().join("b.txt").exists());
    assert!(
        run(
            &repo,
            Action::Merge {
                target: "--abort".into(),
                mode: MergeMode::Default
            }
        )
        .is_err()
    );
    assert!(
        run(
            &repo,
            Action::Merge {
                target: "missing".into(),
                mode: MergeMode::Default
            }
        )
        .is_err()
    );
}

#[test]
fn stops_a_merge_on_conflicts_then_continues_or_aborts() {
    let mut repo = TempRepo::new("merge-conflict");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("a.txt", "feature");
    repo.git(&["switch", "--quiet", "main"]);
    let before = repo.commit("a.txt", "main");

    let error = run(
        &repo,
        Action::Merge {
            target: "feature".into(),
            mode: MergeMode::Default,
        },
    )
    .unwrap_err();
    assert!(error.contains("CONFLICT"), "{error}");
    let snapshot = repo::load(repo.path(), 100, true).unwrap();
    let operation = snapshot.operation.unwrap();
    assert_eq!(operation.kind, OperationKind::Merge);
    assert!(
        operation
            .message
            .unwrap()
            .starts_with("Merge branch 'feature'")
    );
    let unstaged = snapshot.worktree.unwrap().unstaged;
    assert_eq!(files(&unstaged), vec![("a.txt", FileStatus::Conflicted)]);

    // Resolve, stage, and finish the merge.
    std::fs::write(repo.path().join("a.txt"), "resolved").unwrap();
    run(
        &repo,
        Action::Stage {
            paths: vec!["a.txt".into()],
        },
    )
    .unwrap();
    assert_eq!(
        run(&repo, Action::ContinueOperation).unwrap(),
        "Finished the merge"
    );
    assert_eq!(parents(&repo, "HEAD"), 2);
    assert!(
        repo::load(repo.path(), 100, false)
            .unwrap()
            .operation
            .is_none()
    );

    // The same conflict again, but abort this time.
    repo.git(&["reset", "--quiet", "--hard", &before]);
    run(
        &repo,
        Action::Merge {
            target: "feature".into(),
            mode: MergeMode::Default,
        },
    )
    .unwrap_err();
    assert_eq!(
        run(&repo, Action::AbortOperation).unwrap(),
        "Aborted the merge"
    );
    assert_eq!(head(&repo), before);
    assert!(
        repo::load(repo.path(), 100, false)
            .unwrap()
            .operation
            .is_none()
    );
    assert!(
        run(&repo, Action::AbortOperation).is_err(),
        "nothing left to abort"
    );
}

#[test]
fn merges_with_a_merge_commit_or_squashed() {
    let mut repo = TempRepo::new("merge-modes");
    with_identity(&repo);
    let base = repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("b.txt", "Add the menu");
    repo.commit("c.txt", "Add prices");
    repo.git(&["switch", "--quiet", "main"]);

    // main could fast-forward, but gets a merge commit.
    run(
        &repo,
        Action::Merge {
            target: "feature".into(),
            mode: MergeMode::NoFastForward,
        },
    )
    .unwrap();
    assert_eq!(parents(&repo, "HEAD"), 2);

    repo.git(&["reset", "--quiet", "--hard", &base]);
    let message = run(
        &repo,
        Action::Merge {
            target: "feature".into(),
            mode: MergeMode::Squash,
        },
    )
    .unwrap();
    assert!(
        message.starts_with("Squashed feature into main"),
        "{message}"
    );
    assert_eq!(head(&repo), base, "nothing is committed yet");
    let status = repo::load(repo.path(), 100, true)
        .unwrap()
        .worktree
        .unwrap();
    assert_eq!(
        files(&status.staged),
        vec![("b.txt", FileStatus::Added), ("c.txt", FileStatus::Added)]
    );
    let prepared = std::fs::read_to_string(repo.path().join(".git/SQUASH_MSG")).unwrap();
    assert_eq!(
        prepared,
        "Squash merge feature\n\n- Add the menu\n- Add prices\n"
    );
    let snapshot = repo::load(repo.path(), 100, false).unwrap();
    assert_eq!(
        snapshot.squash_message.as_deref(),
        Some("Squash merge feature\n\n- Add the menu\n- Add prices")
    );
}

#[test]
fn checks_a_merge_without_merging() {
    use tributary_lib::actions::MergeOutcome;
    let mut repo = TempRepo::new("merge-check");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    repo.commit("a.txt", "feature");
    repo.commit("b.txt", "more feature");
    repo.git(&["switch", "--quiet", "main"]);

    // main hasn't moved: feature is ahead of it.
    let check = actions::merge_check(repo.path(), "feature", None).unwrap();
    assert_eq!(check.outcome, MergeOutcome::FastForward);
    assert_eq!((check.incoming, check.outgoing), (2, 0));

    repo.commit("c.txt", "main work");
    let check = actions::merge_check(repo.path(), "feature", None).unwrap();
    assert_eq!(check.outcome, MergeOutcome::Clean);
    assert_eq!((check.incoming, check.outgoing), (2, 1));

    repo.commit("a.txt", "main's own a");
    let before = head(&repo);
    let check = actions::merge_check(repo.path(), "feature", None).unwrap();
    assert_eq!(check.outcome, MergeOutcome::Conflicts);
    assert_eq!(check.conflicts, vec!["a.txt".to_owned()]);
    // Nothing changed: no merge started, the branch and the files are as they were.
    assert_eq!(head(&repo), before);
    assert!(!repo.path().join(".git/MERGE_HEAD").exists());
    assert_eq!(read(&repo, "a.txt"), "main's own a");

    // Between two branches, neither checked out; and the other way round.
    let check = actions::merge_check(repo.path(), "main", Some("feature")).unwrap();
    assert_eq!(check.outcome, MergeOutcome::Conflicts);
    let older = repo.git(&["rev-parse", "main~2"]);
    let check = actions::merge_check(repo.path(), &older, Some("main")).unwrap();
    assert_eq!(check.outcome, MergeOutcome::UpToDate);
    assert!(actions::merge_check(repo.path(), "--output=x", None).is_err());
}
