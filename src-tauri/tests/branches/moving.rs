//! Moving a branch that isn't checked out, and pushing it.

use super::*;

#[test]
fn says_how_far_a_branch_would_move_and_what_it_would_leave_behind() {
    let mut repo = TempRepo::new("branch-move-check");
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("a.txt", "Second");
    let third = repo.commit("a.txt", "Third");
    repo.git(&["branch", "testing", &first]);
    let path = repo.path().to_owned();
    let check = |branch: &str, to: &str| actions::branch_move(&path, branch, to).unwrap();

    // Forward two commits: nothing is left behind, and it goes with no remote branch.
    let forward = check("testing", &third);
    assert_eq!(forward.from, first);
    assert_eq!((forward.forward, forward.back, forward.left), (2, 0, 0));
    assert_eq!(forward.push, None);

    // Back from main's tip: those commits stay on main, so none would be on no branch.
    repo.git(&["branch", "--force", "testing", &third]);
    let back = check("testing", &first);
    assert_eq!((back.forward, back.back, back.left), (0, 2, 0));

    // A commit only testing has: moving testing away leaves it on no branch, unless a
    // tag or another branch has it.
    repo.git(&["switch", "--quiet", "--create", "staging", &second]);
    let own = repo.commit("b.txt", "Point the test server at staging");
    repo.git(&["switch", "--quiet", "main"]);
    repo.git(&["branch", "--force", "testing", &own]);
    repo.git(&["branch", "--delete", "--force", "staging"]);
    let sideways = check("testing", &third);
    assert_eq!((sideways.forward, sideways.back, sideways.left), (1, 1, 1));
    repo.git(&["tag", "kept", &own]);
    assert_eq!(check("testing", &third).left, 0);

    // The checked-out branch too (dropping it on a commit resets it).
    assert_eq!(check("main", &first).back, 2);
    // A branch that isn't there, or a commit that isn't.
    assert!(actions::branch_move(repo.path(), "gone", &first).is_err());
    assert!(actions::branch_move(repo.path(), "testing", "not-a-commit").is_err());
}

#[test]
fn moves_a_branch_that_isnt_checked_out_and_undoes_it() {
    let mut repo = TempRepo::new("branch-move");
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("a.txt", "Second");
    repo.git(&["branch", "testing", &first]);
    std::fs::write(repo.path().join("notes.txt"), "work in progress\n").unwrap();
    let move_to = |from: &str, to: &str| Action::MoveBranchTo {
        branch: "testing".into(),
        from: from.into(),
        to: to.into(),
        push: false,
    };

    // Only the branch moves: main, its files and the work in progress stay as they were.
    let done = outcome(&repo, move_to(&first, &second));
    assert_eq!(done.message, format!("Moved testing to {}", &second[..7]));
    assert_eq!(repo.git(&["rev-parse", "testing"]), second);
    assert_eq!(repo.git(&["rev-parse", "HEAD"]), second);
    assert_eq!(repo.git(&["symbolic-ref", "--short", "HEAD"]), "main");
    assert!(repo.path().join("notes.txt").exists());
    // Where it was is kept, to restore.
    assert_eq!(find_backup(&repo, BackupEvent::Reset).id, first);
    assert!(
        repo.git(&["reflog", "-1", "--format=%gs", "testing"])
            .starts_with("branch: Reset to")
    );

    // Not from where it isn't any more: someone moved it since.
    let stale = run(&repo, move_to(&first, &second)).unwrap_err();
    assert!(stale.contains("has moved since"), "{stale}");

    // Undo: back where it was.
    let undo = done.undo.expect("moving a branch can be undone");
    assert_eq!(undo, move_to(&second, &first));
    run(&repo, undo).unwrap();
    assert_eq!(repo.git(&["rev-parse", "testing"]), first);
}

#[test]
fn doesnt_move_the_checked_out_branch_or_one_checked_out_elsewhere() {
    let mut repo = TempRepo::new("branch-move-checked-out");
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("a.txt", "Second");
    let refused = run(
        &repo,
        Action::MoveBranchTo {
            branch: "main".into(),
            from: second.clone(),
            to: first.clone(),
            push: false,
        },
    )
    .unwrap_err();
    assert!(refused.contains("is checked out"), "{refused}");
    assert_eq!(repo.git(&["rev-parse", "main"]), second);

    // Checked out in another working tree: git says so, and it stays.
    let place = TempRepo::empty("branch-move-elsewhere");
    let elsewhere = place.path().join("testing");
    repo.git(&[
        "worktree",
        "add",
        "--quiet",
        "-b",
        "testing",
        elsewhere.to_str().unwrap(),
        &first,
    ]);
    let refused = run(
        &repo,
        Action::MoveBranchTo {
            branch: "testing".into(),
            from: first.clone(),
            to: second,
            push: false,
        },
    )
    .unwrap_err();
    assert!(refused.contains("worktree"), "{refused}");
    assert_eq!(repo.git(&["rev-parse", "testing"]), first);
}

#[test]
fn moves_a_branch_and_pushes_it_forcing_only_when_it_goes_back() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("branch-move-remote.git");
    let mut repo = TempRepo::new("branch-move-push");
    repo.git(&["remote", "add", "origin", remote.url()]);
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("a.txt", "Second");
    let third = repo.commit("a.txt", "Third");
    repo.git(&["push", "--quiet", "origin", "main"]);
    repo.git(&["branch", "testing", &first]);
    repo.git(&["push", "--quiet", "--set-upstream", "origin", "testing"]);
    let move_to = |from: &str, to: &str| Action::MoveBranchTo {
        branch: "testing".into(),
        from: from.into(),
        to: to.into(),
        push: true,
    };

    // It says where pushing goes, and that going forward replaces nothing there.
    let check = actions::branch_move(repo.path(), "testing", &third).unwrap();
    let push = check.push.expect("testing goes with origin/testing");
    assert_eq!(
        (push.remote.as_str(), push.name.as_str(), push.replaced),
        ("origin", "origin/testing", 0)
    );

    // Forward: an ordinary push, and the remote branch moves too.
    let done = outcome(&repo, move_to(&first, &third));
    assert_eq!(
        done.message,
        format!("Moved testing to {} and pushed it to origin", &third[..7])
    );
    assert_eq!(remote.git(&["rev-parse", "testing"]), third);
    assert_eq!(repo.git(&["rev-parse", "origin/testing"]), third);

    // Back: pushing replaces two commits there, so it's a force push.
    let check = actions::branch_move(repo.path(), "testing", &first).unwrap();
    assert_eq!(check.push.unwrap().replaced, 2);
    let back = outcome(&repo, move_to(&third, &second));
    assert_eq!(
        back.message,
        format!(
            "Moved testing to {} and force pushed it to origin",
            &second[..7]
        )
    );
    assert_eq!(remote.git(&["rev-parse", "testing"]), second);
    assert_eq!(find_backup(&repo, BackupEvent::ForcePushed).id, third);

    // Undo: both back where they were.
    run(&repo, back.undo.unwrap()).unwrap();
    assert_eq!(repo.git(&["rev-parse", "testing"]), third);
    assert_eq!(remote.git(&["rev-parse", "testing"]), third);
}

#[test]
fn a_move_whose_push_fails_leaves_the_branch_where_it_was() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("branch-move-refused.git");
    let mut repo = TempRepo::new("branch-move-refused");
    repo.git(&["remote", "add", "origin", remote.url()]);
    let first = repo.commit("a.txt", "First");
    let second = repo.commit("a.txt", "Second");
    repo.git(&["branch", "testing", &second]);
    repo.git(&["push", "--quiet", "--set-upstream", "origin", "testing"]);
    // Someone else pushed to it since the last fetch: the lease stops the force push.
    let other = TempRepo::clone_of("branch-move-other", &remote);
    other.git(&["switch", "--quiet", "testing"]);
    let mut other = other;
    other.commit("b.txt", "Someone else's");
    other.git(&["push", "--quiet", "origin", "testing"]);
    let theirs = remote.git(&["rev-parse", "testing"]);

    let failed = run(
        &repo,
        Action::MoveBranchTo {
            branch: "testing".into(),
            from: second.clone(),
            to: first,
            push: true,
        },
    )
    .unwrap_err();
    assert!(!failed.is_empty());
    assert_eq!(repo.git(&["rev-parse", "testing"]), second);
    assert_eq!(remote.git(&["rev-parse", "testing"]), theirs);

    // One that goes with no remote branch can't be pushed.
    repo.git(&["branch", "solo", &second]);
    let solo = run(
        &repo,
        Action::MoveBranchTo {
            branch: "solo".into(),
            from: second.clone(),
            to: second,
            push: true,
        },
    )
    .unwrap_err();
    assert!(solo.contains("can't be pushed"), "{solo}");
}
