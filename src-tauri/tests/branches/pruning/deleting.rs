//! Deleting them, and putting them back.

use super::*;

/// Pruning offers local branches whose remote branch is gone or that are merged, never
/// the checked-out branch or long-lived ones, deletes only what still points where it did,
/// and can put them all back, upstreams included.
#[test]
fn prunes_gone_and_merged_branches_and_restores_them() {
    let _turn = remote_turn();
    let (mut alice, remote) = alice_and_origin("prune");
    // Merged, then deleted on the remote: a merged pull request.
    branch(&mut alice, "feat/merged", true);
    // Pushed, then deleted on the remote without being merged here: a squash merge.
    let squashed = branch(&mut alice, "feat/squashed", true);
    // Merged locally, never pushed.
    branch(&mut alice, "feat/local", false);
    // Still being worked on.
    branch(&mut alice, "feat/active", true);
    merge(&alice, "feat/merged");
    merge(&alice, "feat/local");
    alice.git(&["branch", "develop"]);
    alice.git(&["push", "--quiet", "origin", "main"]);
    remote.git(&["branch", "-D", "feat/merged", "feat/squashed"]);
    alice.git(&["fetch", "--quiet", "--prune"]);

    let snapshot = repo::load(alice.path(), 100, false).unwrap();
    assert_eq!(snapshot.gone_branches, ["feat/merged", "feat/squashed"]);

    let info = into(&alice, None);
    assert_eq!(info.into.as_deref(), Some("main"));
    let found: Vec<(&str, bool, bool, u32)> = info
        .candidates
        .iter()
        .map(|c| {
            let here = c.here.as_ref().unwrap();
            (c.name.as_str(), c.gone, here.merged, here.unmerged)
        })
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
    assert!(info.candidates.iter().all(|c| c.there.is_none()));
    let first = &info.candidates[0];
    assert_eq!(first.remote.as_deref(), Some("origin"));
    assert_eq!(first.merge.as_deref(), Some("refs/heads/feat/squashed"));

    let tips: Vec<BranchTip> = info.candidates.iter().map(here).collect();
    // A branch that moved since it was listed is left alone; the others still go.
    let mut stale = tips.clone();
    stale[2].id = alice.git(&["rev-parse", "main~1"]);
    assert_eq!(
        delete(&alice, &stale).unwrap(),
        "Deleted 2 branches. Couldn't delete feat/local (it has new commits since)"
    );
    assert_eq!(
        branches_of(&alice),
        ["develop", "feat/active", "feat/local", "main"]
    );

    assert_eq!(put_back(&alice, &tips[..2]).unwrap(), "Restored 2 branches");
    assert_eq!(alice.git(&["rev-parse", "feat/squashed"]), squashed);
    let setting = |key: &str| alice.git(&["config", &format!("branch.feat/squashed.{key}")]);
    assert_eq!(setting("remote"), "origin");
    assert_eq!(setting("merge"), "refs/heads/feat/squashed");
    // Undoing the whole prune skips the branch that was never deleted.
    assert_eq!(
        put_back(&alice, &tips).unwrap(),
        "Nothing to restore: the branches are all there"
    );
    // Restoring over a branch that has since moved is refused.
    alice.git(&["branch", "--force", "feat/local", "main~1"]);
    let refused = put_back(&alice, &tips[2..]).unwrap_err();
    assert!(
        refused.starts_with("Couldn't restore feat/local ("),
        "{refused}"
    );
}

/// Deleting them on the remote too, and undoing it, which pushes them back.
#[test]
fn deletes_in_both_places_and_puts_both_back() {
    let _turn = remote_turn();
    let (mut alice, remote) = alice_and_origin("prune-delete");
    for name in ["feat/a", "feat/b", "feat/there"] {
        branch(&mut alice, name, true);
        merge(&alice, name);
    }
    alice.git(&["push", "--quiet"]);
    alice.git(&["branch", "-D", "feat/there"]);

    let info = into(&alice, None);
    let (a, b, c) = (
        find(&info, "feat/a"),
        find(&info, "feat/b"),
        find(&info, "feat/there"),
    );
    let tips = [here(a), there(a), here(b), there(b), there(c)];
    let done = outcome(
        &alice,
        Action::DeleteBranches {
            branches: tips.to_vec(),
        },
    );
    assert_eq!(done.message, "Deleted 2 branches here and 3 from origin");
    assert!(done.said.is_some(), "said in the language in use too");
    assert_eq!(branches_of(&alice), ["main"]);
    assert_eq!(branches_of(&remote), ["main"]);
    let kept = |event: BackupEvent| {
        actions::backups(alice.path())
            .unwrap()
            .iter()
            .filter(|backup| backup.event == event)
            .count()
    };
    assert_eq!(kept(BackupEvent::Deleted), 2);
    assert_eq!(kept(BackupEvent::DeletedFromRemote), 3);

    assert_eq!(
        done.undo,
        Some(Action::RestoreBranches {
            branches: tips.to_vec()
        })
    );
    assert_eq!(
        put_back(&alice, &tips).unwrap(),
        "Restored 2 branches here and 3 on origin"
    );
    assert_eq!(branches_of(&alice), ["feat/a", "feat/b", "main"]);
    assert_eq!(
        branches_of(&remote),
        ["feat/a", "feat/b", "feat/there", "main"]
    );
    assert_eq!(remote.git(&["rev-parse", "feat/a"]), tips[1].id);
    assert_eq!(
        alice.git(&["rev-parse", "--abbrev-ref", "feat/a@{upstream}"]),
        "origin/feat/a"
    );
    assert_eq!(
        put_back(&alice, &tips).unwrap(),
        "Nothing to restore: the branches are all there"
    );

    // One at a time, each says which.
    let mut said = Vec::new();
    for some in [&tips[..2], &tips[3..4], &tips[3..]] {
        said.push(delete(&alice, some).unwrap());
        said.push(put_back(&alice, some).unwrap());
    }
    assert_eq!(
        said,
        [
            "Deleted feat/a here and from origin",
            "Restored feat/a here and on origin",
            "Deleted feat/b from origin",
            "Pushed feat/b back to origin",
            "Deleted 2 branches from origin",
            "Pushed 2 branches back to origin",
        ]
    );
}

/// Someone else's push since the last fetch is never deleted, nor what they made since pushed
/// over; the others still go.
#[test]
fn leaves_what_changed_on_the_remote() {
    let _turn = remote_turn();
    let (mut alice, remote) = alice_and_origin("prune-changed");
    for name in ["feat/a", "feat/b"] {
        branch(&mut alice, name, true);
        merge(&alice, name);
    }
    alice.git(&["push", "--quiet"]);
    let mut sam = TempRepo::clone_of("prune-changed-sam", &remote);
    sam.git(&["switch", "--quiet", "feat/a"]);
    let more = sam.commit("sam.txt", "More from Sam");
    sam.git(&["push", "--quiet"]);

    let info = into(&alice, None);
    let (a, b) = (find(&info, "feat/a"), find(&info, "feat/b"));
    assert_eq!(
        delete(&alice, &[there(a), there(b)]).unwrap(),
        "Deleted feat/b from origin. Couldn't delete origin/feat/a (it has changed on origin since)"
    );
    assert_eq!(remote.git(&["rev-parse", "feat/a"]), more);
    // Known here since the last fetch: not even tried.
    alice.git(&["fetch", "--quiet"]);
    assert_eq!(
        delete(&alice, &[there(a)]).unwrap_err(),
        "Couldn't delete origin/feat/a (it has changed on origin since)"
    );

    // Made again by Sam since: undoing doesn't push over it, seen here yet or not.
    sam.git(&["push", "--quiet", "origin", "feat/a:feat/b"]);
    for fetched in [false, true] {
        if fetched {
            alice.git(&["fetch", "--quiet"]);
        }
        assert_eq!(
            put_back(&alice, &[there(b)]).unwrap_err(),
            "Couldn't restore origin/feat/b (it exists again on origin)"
        );
    }
    assert_eq!(remote.git(&["rev-parse", "feat/b"]), more);
}

/// A remote that refuses is quoted, and the local branches still go; one that can't be
/// reached stops it all, with nothing deleted here either.
#[test]
fn says_when_the_remote_refuses_or_cant_be_reached() {
    let _turn = remote_turn();
    let (mut alice, remote) = alice_and_origin("prune-refused");
    branch(&mut alice, "feat/a", true);
    merge(&alice, "feat/a");
    alice.git(&["push", "--quiet"]);
    let info = into(&alice, None);
    let tips = [here(&info.candidates[0]), there(&info.candidates[0])];

    alice.git(&["remote", "set-url", "origin", "/nowhere/to/be/found.git"]);
    assert!(delete(&alice, &tips).is_err());
    assert_eq!(branches_of(&alice), ["feat/a", "main"]);
    alice.git(&["remote", "set-url", "origin", remote.url()]);

    remote.git(&["config", "receive.denyDeletes", "true"]);
    assert_eq!(
        delete(&alice, &tips).unwrap(),
        "Deleted branch feat/a. Couldn't delete origin/feat/a (deletion prohibited)"
    );
    assert_eq!(branches_of(&alice), ["main"]);
    assert_eq!(branches_of(&remote), ["feat/a", "main"]);
    // Undone, only the one that went comes back.
    assert_eq!(put_back(&alice, &tips).unwrap(), "Restored branch feat/a");

    let elsewhere = BranchTip {
        on_remote: Some("nope".into()),
        ..tips[1].clone()
    };
    assert_eq!(
        delete(&alice, &[elsewhere]).unwrap_err(),
        "There's no remote called nope."
    );
    assert_eq!(
        delete(&alice, &[]).unwrap_err(),
        "Choose a branch to delete."
    );
}

/// More than one push's worth of them.
#[test]
fn deletes_and_restores_a_lot_at_once() {
    let _turn = remote_turn();
    let (mut alice, remote) = alice_and_origin("prune-many");
    let id = branch(&mut alice, "feat/one", false);
    merge(&alice, "feat/one");
    alice.git(&["push", "--quiet"]);
    let all: Vec<String> = (0..90).map(|n| format!("old/{n:02}")).collect();
    let refspecs: Vec<String> = all.iter().map(|n| format!("{id}:refs/heads/{n}")).collect();
    let mut push = vec!["push", "--quiet", "origin"];
    push.extend(refspecs.iter().map(String::as_str));
    alice.git(&push);

    let info = into(&alice, None);
    assert_eq!(info.candidates.len(), 91);
    let tips: Vec<BranchTip> = all.iter().map(|name| on_origin(name, &id)).collect();
    assert_eq!(
        delete(&alice, &tips).unwrap(),
        "Deleted 90 branches from origin"
    );
    assert_eq!(branches_of(&remote), ["main"]);
    assert_eq!(
        put_back(&alice, &tips).unwrap(),
        "Pushed 90 branches back to origin"
    );
    assert_eq!(branches_of(&remote).len(), 91);
}
