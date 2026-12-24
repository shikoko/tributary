//! Which are offered, and what's said about them.

use super::*;

/// Old branches are offered when asked, here and on the remote, saying what isn't merged.
#[test]
fn offers_old_branches_in_both_places_when_asked() {
    let _turn = remote_turn();
    let (mut alice, _remote) = alice_and_origin("prune-old");
    branch(&mut alice, "feat/here", false);
    branch(&mut alice, "feat/there", true);
    alice.git(&["branch", "-D", "feat/there"]);
    alice.git(&["branch", "develop"]);
    alice.git(&["push", "--quiet", "origin", "develop"]);
    assert!(into(&alice, None).candidates.is_empty());

    // The tests' commits are from 2023: after a year without any, they're offered.
    let old = actions::prune_candidates(alice.path(), Some(365), None).unwrap();
    assert_eq!(names(&old), ["feat/here", "feat/there"]);
    let here = find(&old, "feat/here").here.as_ref().unwrap();
    assert!(here.idle && !here.merged);
    assert_eq!(here.unmerged, 1);
    let there = find(&old, "feat/there");
    assert!(there.here.is_none());
    let there = there.there.as_ref().unwrap();
    assert!(there.idle && !there.merged);
    assert_eq!(there.unmerged, 1);
    // Nothing is a hundred years old.
    let none = actions::prune_candidates(alice.path(), Some(36_500), None).unwrap();
    assert!(none.candidates.is_empty());
}

/// The remote's merged branches are found with the local ones of their name, or on their own,
/// each place with what's true of it there.
#[test]
fn finds_merged_branches_on_the_remote_too() {
    let _turn = remote_turn();
    let (mut alice, _remote) = alice_and_origin("prune-both");
    branch(&mut alice, "feat/both", true);
    branch(&mut alice, "feat/only-there", true);
    // Sam's, only on the remote.
    alice.git(&["switch", "--quiet", "-c", "feat/sams", "main"]);
    alice.git(&[
        "commit",
        "--quiet",
        "--allow-empty",
        "--author=Sam Okafor <sam@example.com>",
        "-m",
        "Sam's work",
    ]);
    alice.git(&["push", "--quiet", "origin", "feat/sams"]);
    // Someone pushed more to it on the remote since it was merged.
    branch(&mut alice, "feat/more-there", true);
    // More was done on it here since it was merged: still being worked on.
    branch(&mut alice, "feat/more-here", true);
    // Checked out in another folder.
    branch(&mut alice, "feat/elsewhere", true);
    for name in [
        "feat/both",
        "feat/only-there",
        "feat/sams",
        "feat/more-there",
        "feat/more-here",
        "feat/elsewhere",
    ] {
        merge(&alice, name);
    }
    alice.git(&["switch", "--quiet", "feat/more-there"]);
    alice.commit("more.txt", "More, there");
    alice.git(&["push", "--quiet"]);
    alice.git(&["reset", "--quiet", "--hard", "HEAD~1"]);
    alice.git(&["switch", "--quiet", "feat/more-here"]);
    alice.commit("more.txt", "More, here");
    alice.git(&["switch", "--quiet", "main"]);
    alice.git(&["branch", "-D", "feat/only-there", "feat/sams"]);
    // Long-lived, and one nobody has committed to yet.
    alice.git(&["push", "--quiet", "origin", "main", "main:develop"]);
    alice.git(&["push", "--quiet", "origin", "main:feat/just-made"]);
    alice.git(&["remote", "set-head", "origin", "main"]);
    let elsewhere = TempRepo::empty("prune-both-elsewhere");
    alice.git(&[
        "worktree",
        "add",
        "--quiet",
        "--force",
        elsewhere.url(),
        "feat/elsewhere",
    ]);

    let info = into(&alice, None);
    assert_eq!(info.remote.as_deref(), Some("origin"));
    assert!(info.shared);
    assert_eq!(
        names(&info),
        [
            "feat/both",
            "feat/just-made",
            "feat/more-there",
            "feat/only-there",
            "feat/sams"
        ]
    );
    let both = find(&info, "feat/both");
    let (local, remote) = (both.here.as_ref().unwrap(), both.there.as_ref().unwrap());
    assert!(local.merged && remote.merged && !both.gone);
    assert!(local.mine && remote.mine, "whatever its capitals");
    assert_eq!(local.id, remote.id);
    assert_eq!(remote.summary, "feat/both");

    let only_there = find(&info, "feat/only-there");
    assert!(only_there.here.is_none() && only_there.remote.is_none());
    assert!(only_there.there.as_ref().unwrap().merged);
    let sams = find(&info, "feat/sams").there.as_ref().unwrap();
    assert!(sams.merged && !sams.mine);
    assert_eq!(sams.author, "Sam Okafor");

    let more = find(&info, "feat/more-there");
    assert!(more.here.as_ref().unwrap().merged);
    let remote = more.there.as_ref().unwrap();
    assert!(!remote.merged);
    assert_eq!(remote.unmerged, 1);

    let made = find(&info, "feat/just-made").there.as_ref().unwrap();
    assert!(made.merged && made.at_tip);
    assert!(!sams.at_tip);
}

/// "Merged" is measured against the branch chosen, and for the remote's branches against what
/// the remote has of it: a merge that isn't pushed yet doesn't make them safe to delete.
#[test]
fn measures_merged_against_the_branch_chosen() {
    let _turn = remote_turn();
    let (mut alice, _remote) = alice_and_origin("prune-into");
    branch(&mut alice, "feat/in-develop", true);
    branch(&mut alice, "feat/in-main", true);
    branch(&mut alice, "feat/not-pushed", true);
    alice.git(&["switch", "--quiet", "-c", "develop"]);
    merge(&alice, "feat/in-develop");
    alice.git(&["push", "--quiet", "-u", "origin", "develop"]);
    alice.git(&["switch", "--quiet", "-c", "try/spike"]);
    merge(&alice, "feat/in-main");
    alice.git(&["switch", "--quiet", "main"]);
    merge(&alice, "feat/in-main");
    alice.git(&["push", "--quiet"]);
    merge(&alice, "feat/not-pushed");

    let main = into(&alice, Some("main"));
    assert_eq!(names(&main), ["feat/in-main", "feat/not-pushed"]);
    let waiting = find(&main, "feat/not-pushed");
    assert!(waiting.here.as_ref().unwrap().merged);
    let remote = waiting.there.as_ref().unwrap();
    assert!(!remote.merged, "the merge is only here");
    assert_eq!(remote.unmerged, 1);

    let develop = into(&alice, Some("develop"));
    assert_eq!(develop.into.as_deref(), Some("develop"));
    assert_eq!(names(&develop), ["feat/in-develop"]);
    assert!(develop.candidates[0].there.as_ref().unwrap().merged);

    // Only here: nothing on the remote can be told to be in it there.
    let spike = into(&alice, Some("try/spike"));
    assert!(!spike.shared);
    assert_eq!(names(&spike), ["feat/in-develop", "feat/in-main"]);
    assert!(
        spike
            .candidates
            .iter()
            .all(|c| { c.here.as_ref().unwrap().merged && !c.there.as_ref().unwrap().merged })
    );

    // The usual ones first, then the others, each once.
    assert_eq!(main.choices[..2], ["main", "develop"]);
    let mut choices = main.choices.clone();
    choices.sort_unstable();
    choices.dedup();
    assert_eq!(choices.len(), 6);
    assert_eq!(main.choices.len(), 6);

    let targets = ["main", "develop", "try/spike"].map(str::to_owned);
    assert_eq!(
        actions::merged_counts(alice.path(), &targets, &[]).unwrap(),
        [2, 1, 2]
    );
    // Protected and pinned ones aren't listed, so they aren't counted.
    let without = ["feat/in-main".to_owned()];
    assert_eq!(
        actions::merged_counts(alice.path(), &targets, &without).unwrap(),
        [1, 1, 1]
    );
    let missing = actions::prune_candidates(alice.path(), None, Some("nope")).unwrap_err();
    assert_eq!(missing.to_string(), "There is no branch nope.");
}

/// A branch whose remote branch was deleted can be chosen too, and is counted: only what's here
/// is left to measure against.
#[test]
fn measures_against_a_branch_gone_from_the_remote() {
    let _turn = remote_turn();
    let (mut alice, remote) = alice_and_origin("prune-gone-into");
    branch(&mut alice, "feat/small", true);
    alice.git(&["switch", "--quiet", "-c", "feat/big"]);
    merge(&alice, "feat/small");
    alice.git(&["push", "--quiet", "-u", "origin", "feat/big"]);
    alice.git(&["switch", "--quiet", "main"]);
    remote.git(&["branch", "-D", "feat/big"]);
    alice.git(&["fetch", "--quiet", "--prune"]);

    let info = into(&alice, Some("feat/big"));
    assert_eq!(names(&info), ["feat/small"]);
    assert!(!info.shared);
    assert!(info.candidates[0].here.as_ref().unwrap().merged);
    assert!(!info.candidates[0].there.as_ref().unwrap().merged);
    let targets = ["main", "feat/big"].map(str::to_owned);
    assert_eq!(
        actions::merged_counts(alice.path(), &targets, &[]).unwrap(),
        [0, 1]
    );
}

/// In a fork, main follows the original repository's: what's merged there is merged, though
/// the fork's own main hasn't got it yet.
#[test]
fn counts_what_the_original_of_a_fork_merged() {
    let _turn = remote_turn();
    let (mut alice, _remote) = alice_and_origin("prune-fork");
    let original = TempRepo::bare("prune-fork-original.git");
    branch(&mut alice, "feat/x", true);
    merge(&alice, "feat/x");
    alice.git(&["remote", "add", "upstream", original.url()]);
    alice.git(&["push", "--quiet", "-u", "upstream", "main"]);
    // As before pulling it: only the original has the merge.
    alice.git(&["reset", "--quiet", "--hard", "HEAD~1"]);

    let info = into(&alice, None);
    assert_eq!(info.remote.as_deref(), Some("origin"));
    let found = find(&info, "feat/x");
    assert!(found.here.as_ref().unwrap().merged);
    assert!(found.there.as_ref().unwrap().merged);
}

/// Without a remote, there's only here; without a usual main branch, one has to be chosen.
#[test]
fn works_without_a_remote_or_a_usual_main_branch() {
    let mut alone = TempRepo::empty("prune-alone");
    alone.git(&["init", "--quiet", "--initial-branch=work"]);
    alone.commit("a.txt", "First");
    alone.git(&["branch", "feat/a"]);
    alone.commit("b.txt", "Second");
    let info = into(&alone, None);
    assert_eq!((info.into.as_deref(), info.remote.as_deref()), (None, None));
    assert!(info.candidates.is_empty() && !info.shared);
    assert_eq!(info.choices, ["work", "feat/a"]);
    let info = into(&alone, Some("work"));
    assert_eq!(names(&info), ["feat/a"]);
    assert!(info.candidates[0].there.is_none());
}
