//! Pruning branches, and the backups kept of changed branches.

use super::*;

/// Pruning offers local branches whose remote branch is gone or that are merged, never
/// the checked-out branch or long-lived ones, deletes only what still points where it did,
/// and can put them all back, upstreams included.
#[test]
fn prunes_gone_and_merged_branches_and_restores_them() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("prune-remote.git");
    let mut alice = TempRepo::new("prune-alice");
    alice.git(&["remote", "add", "origin", remote.url()]);
    alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);

    // Merged, then deleted on the remote: a merged pull request.
    alice.git(&["switch", "--quiet", "-c", "feat/merged"]);
    alice.commit("merged.txt", "Merged work");
    alice.git(&["push", "--quiet", "-u", "origin", "feat/merged"]);
    // Pushed, then deleted on the remote without being merged here: a squash merge.
    alice.git(&["switch", "--quiet", "-c", "feat/squashed", "main"]);
    alice.commit("squashed.txt", "Squashed work");
    alice.git(&["push", "--quiet", "-u", "origin", "feat/squashed"]);
    // Merged locally, never pushed.
    alice.git(&["switch", "--quiet", "-c", "feat/local", "main"]);
    alice.commit("local.txt", "Local work");
    // Still being worked on.
    alice.git(&["switch", "--quiet", "-c", "feat/active", "main"]);
    alice.commit("active.txt", "Active work");
    alice.git(&["push", "--quiet", "-u", "origin", "feat/active"]);
    alice.git(&["switch", "--quiet", "main"]);
    alice.git(&["merge", "--quiet", "--no-edit", "feat/merged"]);
    alice.git(&["merge", "--quiet", "--no-edit", "feat/local"]);
    alice.git(&["branch", "develop"]);
    alice.git(&["push", "--quiet", "origin", "main"]);
    remote.git(&["branch", "-D", "feat/merged", "feat/squashed"]);
    alice.git(&["fetch", "--quiet", "--prune"]);

    let snapshot = repo::load(alice.path(), 100, false).unwrap();
    assert_eq!(snapshot.gone_branches, ["feat/merged", "feat/squashed"]);

    let info = actions::prune_candidates(alice.path(), None).unwrap();
    assert_eq!(info.base.as_deref(), Some("origin/main"));
    let found: Vec<(&str, bool, bool, u32)> = info
        .candidates
        .iter()
        .map(|c| (c.name.as_str(), c.gone, c.merged, c.unmerged))
        .collect();
    assert_eq!(
        found,
        [
            ("feat/squashed", true, false, 1),
            ("feat/merged", true, true, 0),
            ("feat/local", false, true, 0),
        ],
        "gone first, newest first; not main, develop or feat/active"
    );
    let squashed = &info.candidates[0];
    assert_eq!(squashed.upstream.as_deref(), Some("origin/feat/squashed"));
    assert_eq!(squashed.remote.as_deref(), Some("origin"));
    assert_eq!(squashed.merge.as_deref(), Some("refs/heads/feat/squashed"));
    assert!(info.candidates.iter().all(|c| !c.idle));

    // Old branches too: the test's commits are from 2023, so after a year without any,
    // feat/active is offered, idle and with its commit not in main. main and develop never are.
    let old = actions::prune_candidates(alice.path(), Some(365)).unwrap();
    let active = old
        .candidates
        .iter()
        .find(|c| c.name == "feat/active")
        .expect("feat/active is offered");
    assert!(active.idle && !active.merged && !active.gone);
    assert_eq!(active.unmerged, 1);
    assert!(
        old.candidates
            .iter()
            .all(|c| c.name != "main" && c.name != "develop")
    );
    // Nothing is a hundred years old.
    let none = actions::prune_candidates(alice.path(), Some(36_500)).unwrap();
    assert!(
        none.candidates
            .iter()
            .all(|c| !c.idle && c.name != "feat/active")
    );

    let tips: Vec<BranchTip> = info
        .candidates
        .iter()
        .map(|c| BranchTip {
            name: c.name.clone(),
            id: c.id.clone(),
            remote: c.remote.clone(),
            merge: c.merge.clone(),
        })
        .collect();
    // A branch that moved since it was listed is left alone; the others still go.
    let mut stale = tips.clone();
    stale[2].id = alice.git(&["rev-parse", "main~1"]);
    let message = run(&alice, Action::DeleteBranches { branches: stale }).unwrap();
    assert_eq!(
        message,
        "Deleted 2 branches. Couldn't delete feat/local (it has new commits since)"
    );
    let left = alice.git(&["branch", "--format=%(refname:short)"]);
    assert_eq!(
        left.lines().collect::<Vec<_>>(),
        ["develop", "feat/active", "feat/local", "main"]
    );

    assert_eq!(
        run(
            &alice,
            Action::RestoreBranches {
                branches: tips[..2].to_vec()
            }
        )
        .unwrap(),
        "Restored 2 branches"
    );
    assert_eq!(alice.git(&["rev-parse", "feat/squashed"]), squashed.id);
    assert_eq!(
        alice.git(&["config", "branch.feat/squashed.remote"]),
        "origin"
    );
    assert_eq!(
        alice.git(&["config", "branch.feat/squashed.merge"]),
        "refs/heads/feat/squashed"
    );
    // Undoing the whole prune skips the branch that was never deleted.
    assert_eq!(
        run(
            &alice,
            Action::RestoreBranches {
                branches: tips.clone()
            }
        )
        .unwrap(),
        "Nothing to restore: the branches are all there"
    );
    // Restoring over a branch that has since moved is refused.
    alice.git(&["branch", "--force", "feat/local", "main~1"]);
    assert!(
        run(
            &alice,
            Action::RestoreBranches {
                branches: tips[2..].to_vec()
            }
        )
        .is_err()
    );
}

/// Deleting, resetting, rebasing and force-pushing keep a backup of where the branch was
/// (out of the graph), which can be put back without overwriting anything; deleting says
/// what would be lost; deleting from the remote can be undone.
#[test]
fn keeps_backups_of_changed_branches_and_restores_them() {
    let _turn = remote_turn();
    let remote = TempRepo::bare("backup-remote.git");
    let mut alice = TempRepo::new("backup-alice");
    with_identity(&alice);
    alice.git(&["remote", "add", "origin", remote.url()]);
    let first = alice.commit("a.txt", "First");
    alice.git(&["push", "--quiet", "-u", "origin", "main"]);
    alice.git(&["switch", "--quiet", "-c", "feat/x"]);
    let x = alice.commit("x.txt", "X work");
    alice.git(&["switch", "--quiet", "main"]);

    // What deleting would lose: feat/x's own commit; nothing for main, which is on origin.
    let lost = actions::lost_commits(alice.path(), "refs/heads/feat/x").unwrap();
    assert_eq!(lost.count, 1);
    assert_eq!(
        (
            lost.commits[0].id.as_str(),
            lost.commits[0].summary.as_str()
        ),
        (x.as_str(), "X work")
    );
    assert_eq!(
        actions::lost_commits(alice.path(), "refs/heads/main")
            .unwrap()
            .count,
        0
    );

    // Deleting keeps a backup, which isn't drawn in the graph and can be restored.
    run(
        &alice,
        Action::DeleteBranch {
            name: "feat/x".into(),
            force: true,
        },
    )
    .unwrap();
    let snapshot = repo::load(alice.path(), 100, false).unwrap();
    assert!(
        snapshot.commits.iter().all(|c| c.id != x),
        "backups stay out of the graph"
    );
    let backups = actions::backups(alice.path()).unwrap();
    assert_eq!(backups.len(), 1);
    let deleted = &backups[0];
    assert_eq!(
        (
            deleted.event,
            deleted.name.as_str(),
            deleted.remote,
            deleted.id.as_str()
        ),
        (BackupEvent::Deleted, "feat/x", false, x.as_str())
    );
    assert_eq!(
        (deleted.summary.as_str(), deleted.current.as_deref()),
        ("X work", None)
    );
    assert_eq!(
        restore(&alice, &deleted.reference).unwrap(),
        "Restored feat/x"
    );
    assert_eq!(alice.git(&["rev-parse", "feat/x"]), x);
    assert_eq!(
        restore(&alice, &deleted.reference).unwrap(),
        "feat/x is already there, as it was"
    );

    // A hard reset keeps the old tip; restoring puts it beside the moved branch.
    let second = alice.commit("b.txt", "Second");
    run(&alice, Action::ResetHard { id: first.clone() }).unwrap();
    let reset = find_backup(&alice, BackupEvent::Reset);
    assert_eq!(
        (
            reset.name.as_str(),
            reset.id.as_str(),
            reset.current.as_deref()
        ),
        ("main", second.as_str(), Some(first.as_str()))
    );
    assert_eq!(
        restore(&alice, &reset.reference).unwrap(),
        "main has changed since, so its earlier version is now the branch main-restored"
    );
    assert_eq!(alice.git(&["rev-parse", "main-restored"]), second);

    // A force push keeps what it replaced on the remote.
    alice.git(&["push", "--quiet", "origin", "main-restored:main"]);
    alice.git(&["fetch", "--quiet"]);
    run(
        &alice,
        Action::Push {
            force: true,
            no_verify: false,
            overwrite: false,
        },
    )
    .unwrap();
    assert_eq!(remote.git(&["rev-parse", "main"]), first);
    let pushed = find_backup(&alice, BackupEvent::ForcePushed);
    assert_eq!(
        (pushed.name.as_str(), pushed.remote, pushed.id.as_str()),
        ("origin/main", true, second.as_str())
    );
    assert_eq!(
        restore(&alice, &pushed.reference).unwrap(),
        "The earlier version of origin/main is now the local branch main-before-force-push"
    );
    assert_eq!(alice.git(&["rev-parse", "main-before-force-push"]), second);

    // A rebase keeps the branch's old tip.
    alice.git(&["switch", "--quiet", "-c", "feat/y"]);
    let y = alice.commit("y.txt", "Y work");
    alice.git(&["switch", "--quiet", "main"]);
    alice.commit("c.txt", "Third");
    alice.git(&["switch", "--quiet", "feat/y"]);
    run(
        &alice,
        Action::Rebase {
            onto: "main".into(),
        },
    )
    .unwrap();
    let rebased = find_backup(&alice, BackupEvent::Rebased);
    assert_eq!(
        (rebased.name.as_str(), rebased.id.as_str()),
        ("feat/y", y.as_str())
    );

    // Deleting from the remote: undo pushes it back, and so does its backup.
    alice.git(&["push", "--quiet", "origin", "feat/x"]);
    alice.git(&["fetch", "--quiet"]);
    assert_eq!(
        actions::lost_commits(alice.path(), "refs/remotes/origin/feat/x")
            .unwrap()
            .count,
        0,
        "feat/x is still a local branch"
    );
    run(
        &alice,
        Action::DeleteRemoteBranch {
            name: "origin/feat/x".into(),
        },
    )
    .unwrap();
    assert_eq!(
        run(
            &alice,
            Action::RestoreRemoteBranch {
                name: "origin/feat/x".into(),
                id: x.clone()
            }
        )
        .unwrap(),
        "Pushed feat/x back to origin"
    );
    assert_eq!(remote.git(&["rev-parse", "feat/x"]), x);
    run(
        &alice,
        Action::DeleteRemoteBranch {
            name: "origin/feat/x".into(),
        },
    )
    .unwrap();
    let from_remote = find_backup(&alice, BackupEvent::DeletedFromRemote);
    assert_eq!(
        restore(&alice, &from_remote.reference).unwrap(),
        "Pushed feat/x back to origin"
    );
    assert_eq!(remote.git(&["rev-parse", "feat/x"]), x);

    // Backups can be removed.
    let count = actions::backups(alice.path()).unwrap().len();
    run(
        &alice,
        Action::RemoveBackup {
            reference: from_remote.reference,
        },
    )
    .unwrap();
    assert_eq!(actions::backups(alice.path()).unwrap().len(), count - 1);
}
