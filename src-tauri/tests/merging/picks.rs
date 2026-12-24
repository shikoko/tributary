//! Cherry-picking and reverting, one commit or several, and bisecting.

use super::*;

#[test]
fn cherry_picks_and_reverts() {
    let mut repo = TempRepo::new("pick-revert");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    let picked = repo.commit("b.txt", "Add b");
    repo.git(&["switch", "--quiet", "main"]);

    let message = run(&repo, Action::CherryPick { id: picked.clone() }).unwrap();
    assert_eq!(message, format!("Cherry-picked {} onto main", &picked[..7]));
    assert_eq!(repo.git(&["log", "-1", "--format=%s"]), "Add b");
    assert!(repo.path().join("b.txt").exists());

    let added = head(&repo);
    run(&repo, Action::Revert { id: added }).unwrap();
    assert!(
        repo.git(&["log", "-1", "--format=%s"])
            .starts_with("Revert \"Add b\"")
    );
    assert!(!repo.path().join("b.txt").exists());

    // Reverting a merge commit works too (against its first parent).
    repo.git(&["merge", "--quiet", "--no-ff", "--no-edit", "feature"]);
    let merge = head(&repo);
    run(&repo, Action::Revert { id: merge }).unwrap();
    assert!(!repo.path().join("b.txt").exists());
}

#[test]
fn cherry_picks_onto_a_branch_that_isnt_checked_out() {
    let mut repo = TempRepo::new("pick-onto");
    with_identity(&repo);
    repo.commit("a.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "release"]);
    repo.commit("a.txt", "Release a");
    repo.git(&["switch", "--quiet", "--create", "feature", "main"]);
    let picked = repo.commit("b.txt", "Add b");
    let conflicting = repo.commit("a.txt", "Feature a");
    repo.git(&["switch", "--quiet", "main"]);
    let before = repo.git(&["rev-parse", "release"]);
    let main_before = head(&repo);
    std::fs::write(repo.path().join("notes.txt"), "work in progress\n").unwrap();
    let onto = |id: &str, branch: &str| Action::CherryPickOnto {
        id: id.to_owned(),
        branch: branch.to_owned(),
    };

    // A new commit on release, with the picked one's message and author; main, its files
    // and the work in progress are as they were.
    let done = outcome(&repo, onto(&picked, "release"));
    assert_eq!(
        done.message,
        format!("Cherry-picked {} onto release", &picked[..7])
    );
    let new = repo.git(&["rev-parse", "release"]);
    assert_eq!(done.backup.as_deref(), Some(new.as_str()));
    assert_eq!(repo.git(&["rev-parse", "release^"]), before);
    assert_eq!(
        repo.git(&["log", "-1", "--format=%s|%an", "release"]),
        "Add b|Test Author"
    );
    assert_eq!(repo.git(&["show", "release:b.txt"]), "Add b");
    assert_eq!(repo.git(&["show", "release:a.txt"]), "Release a");
    assert_eq!(head(&repo), main_before);
    assert!(!repo.path().join("b.txt").exists());
    assert_eq!(read(&repo, "notes.txt"), "work in progress\n");

    // Again: release has it already. One that conflicts there: nothing changes.
    let again = run(&repo, onto(&picked, "release")).unwrap_err();
    assert!(again.contains("already has"), "{again}");
    let conflict = run(&repo, onto(&conflicting, "release")).unwrap_err();
    assert!(conflict.contains("conflicts with release"), "{conflict}");
    assert_eq!(repo.git(&["rev-parse", "release"]), new);

    // Undo: back where it was. Not twice: it has moved on since.
    let drop = || Action::DropTip {
        branch: "release".into(),
        id: new.clone(),
    };
    run(&repo, drop()).unwrap();
    assert_eq!(repo.git(&["rev-parse", "release"]), before);
    let twice = run(&repo, drop()).unwrap_err();
    assert!(twice.contains("moved on"), "{twice}");

    // Onto the checked-out branch: the usual cherry-pick.
    run(&repo, onto(&picked, "main")).unwrap();
    assert_eq!(read(&repo, "b.txt"), "Add b");
}

#[test]
fn cherry_picks_and_reverts_several_commits() {
    let mut repo = TempRepo::new("multi-pick");
    with_identity(&repo);
    repo.commit("base.txt", "base");
    repo.git(&["switch", "--quiet", "--create", "feature"]);
    let one = repo.commit("notes.txt", "one");
    let two = repo.commit("notes.txt", "one\ntwo");
    repo.git(&["switch", "--quiet", "main"]);

    let message = run(
        &repo,
        Action::CherryPickMany {
            ids: vec![one.clone(), two.clone()],
        },
    )
    .unwrap();
    assert_eq!(message, "Cherry-picked 2 commits onto main");
    assert_eq!(read(&repo, "notes.txt"), "one\ntwo");
    // In order: the second one builds on the first. (git joins a two-line subject.)
    assert_eq!(repo.git(&["log", "-2", "--format=%s"]), "one two\none");

    let picked_two = head(&repo);
    let picked_one = repo.git(&["rev-parse", "HEAD~1"]);
    run(
        &repo,
        Action::RevertMany {
            ids: vec![picked_two, picked_one],
        },
    )
    .unwrap();
    assert!(!repo.path().join("notes.txt").exists());

    let twice = run(
        &repo,
        Action::CherryPickMany {
            ids: vec![one.clone(), one],
        },
    );
    assert!(twice.unwrap_err().contains("twice"));
}

#[test]
fn bisects_to_the_first_bad_commit() {
    use actions::Verdict;
    let mut repo = TempRepo::new("bisect");
    with_identity(&repo);
    let mut ids = Vec::new();
    for n in 0..9 {
        let state = if n >= 5 { "broken" } else { "ok" };
        std::fs::write(repo.path().join("state.txt"), state).unwrap();
        repo.git(&["add", "state.txt"]);
        ids.push(repo.commit(&format!("file{n}.txt"), &format!("Step {n}")));
    }
    let first_bad = ids[5].clone();

    let backwards = run(
        &repo,
        Action::BisectStart {
            bad: ids[0].clone(),
            good: ids[8].clone(),
        },
    );
    assert!(backwards.unwrap_err().contains("before the bad one"));

    let started = run(
        &repo,
        Action::BisectStart {
            bad: ids[8].clone(),
            good: ids[0].clone(),
        },
    )
    .unwrap();
    assert!(started.starts_with("Bisecting"), "{started}");
    let mut steps = 0;
    let found = loop {
        let snapshot = repo::load(repo.path(), 100, false).unwrap();
        let bisect = snapshot.bisect.expect("bisecting");
        assert_eq!(bisect.start.as_deref(), Some("main"));
        assert!(
            snapshot.operation.is_none(),
            "a bisect isn't an operation to continue or abort"
        );
        if let Some(found) = bisect.found {
            break found;
        }
        let verdict = if read(&repo, "state.txt") == "broken" {
            Verdict::Bad
        } else {
            Verdict::Good
        };
        run(&repo, Action::BisectMark { verdict, id: None }).unwrap();
        steps += 1;
        assert!(steps < 6, "too many steps");
    };
    assert_eq!(found, first_bad);
    assert!(steps <= 4, "{steps} steps for 8 commits");

    let stopped = run(&repo, Action::BisectReset).unwrap();
    assert_eq!(stopped, "Stopped bisecting, back on main");
    let snapshot = repo::load(repo.path(), 100, false).unwrap();
    assert!(snapshot.bisect.is_none());
    assert_eq!(snapshot.head_branch.as_deref(), Some("main"));
}
