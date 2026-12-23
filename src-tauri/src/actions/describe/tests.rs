use super::*;

fn on_branch() -> Before {
    Before {
        branch: Some("main".into()),
        commit: Some("c3".into()),
    }
}

#[test]
fn shows_long_actions_with_their_words() {
    let push = Action::Push {
        force: false,
        no_verify: false,
        overwrite: false,
    };
    let info = push.info();
    assert_eq!(info.running, Some(Running::Push));
    assert_eq!(info.label.as_deref(), Some("Pushing"));
    assert!(info.cancellable && info.remote && !info.retryable);
    let forced = Action::Push {
        force: true,
        no_verify: false,
        overwrite: false,
    };
    assert_eq!(forced.info().label.as_deref(), Some("Force pushing"));
    let elsewhere = Action::PushTo {
        branch: "main".into(),
        remote: "fork".into(),
        no_verify: false,
    }
    .info();
    assert_eq!(elsewhere.running, Some(Running::Push));
    assert_eq!(elsewhere.label.as_deref(), Some("Pushing"));
    assert!(elsewhere.cancellable && elsewhere.remote && elsewhere.rewrites.is_none());
    let from_now_on = Action::SetPushRemote {
        branch: "main".into(),
        remote: "fork".into(),
    }
    .info();
    assert!(from_now_on.running.is_none() && from_now_on.rewrites.is_none());
    let checkout = Action::CheckoutRemoteBranch {
        name: "origin/art/barber".into(),
    };
    let info = checkout.info();
    assert_eq!(info.label.as_deref(), Some("Checking out art/barber"));
    assert!(!info.cancellable && !info.remote && info.retryable);
    // Taking a rebased branch's version, and moving it back, update the files as a
    // checkout does, with their own words.
    let take = Action::TakeUpstream {
        branch: "rooms".into(),
        from: "a".into(),
        to: "b".into(),
        keep: vec![],
        checkout: false,
    };
    let info = take.info();
    assert_eq!(info.running, Some(Running::Checkout));
    assert_eq!(
        info.label.as_deref(),
        Some("Updating rooms to its rebased version")
    );
    assert!(info.retryable);
    let back = Action::MoveBranch {
        branch: "rooms".into(),
        from: "b".into(),
        to: "a".into(),
    };
    assert_eq!(back.info().label.as_deref(), Some("Moving rooms back"));
    assert_eq!(Action::StageAll.info().running, None);
}

#[test]
fn runs_again_with_changes_put_aside_as_what_it_runs() {
    let retry = Action::StashAndRetry {
        action: Box::new(Action::Pull),
        include_untracked: false,
    };
    assert_eq!(retry.info().label.as_deref(), Some("Pulling"));
    let created = Action::CreateBranch {
        name: "art/barber".into(),
        id: "c3".into(),
        checkout: false,
    };
    assert_eq!(created.info().running, None);
}

#[test]
fn says_which_actions_rewrite_history() {
    let rebase = Action::Rebase {
        onto: "main".into(),
    };
    assert_eq!(
        rebase.info().rewrites.map(|r| r.confirm),
        Some("Rebase".into())
    );
    assert_eq!(Action::Pull.info().rewrites, None);
    // Amending replaces the last commit; a new commit only adds one.
    let commit = |amend| Action::Commit {
        message: "Fix the door".into(),
        amend,
        no_verify: false,
    };
    assert_eq!(
        commit(true).info().rewrites.map(|r| r.confirm),
        Some("Amend it".into())
    );
    assert_eq!(commit(false).info().rewrites, None);
    // Either way, moving the branch back undoes it, keeping the changes staged.
    assert_eq!(
        undo(&commit(true), &on_branch(), None),
        Some(Action::ResetSoft { id: "c3".into() })
    );
    let soft = Action::ResetSoft { id: "c1".into() }
        .info()
        .rewrites
        .unwrap();
    assert_eq!(soft.confirm, "Reset it");
    assert!(soft.how.contains("come off"), "{}", soft.how);
    let edit = Action::EditMessage {
        id: "c1".into(),
        message: "New".into(),
    };
    assert_eq!(
        edit.info().rewrites.map(|r| r.confirm),
        Some("Save message".into())
    );
    // Its files are as they were: moving the branch back undoes it.
    assert_eq!(
        undo(&edit, &on_branch(), None),
        Some(Action::ResetSoft { id: "c3".into() })
    );
}

#[test]
fn goes_back_to_where_head_was_after_a_checkout() {
    let checkout = Action::CheckoutBranch {
        name: "feat".into(),
    };
    assert_eq!(
        undo(&checkout, &on_branch(), None),
        Some(Action::CheckoutBranch {
            name: "main".into()
        })
    );
    let detached = Before {
        branch: None,
        commit: Some("c3".into()),
    };
    assert_eq!(
        undo(&checkout, &detached, None),
        Some(Action::CheckoutCommit { id: "c3".into() })
    );
}

#[test]
fn resets_after_history_changes_and_keeps_the_changes_after_a_commit() {
    let rebase = Action::Rebase { onto: "x".into() };
    assert_eq!(
        undo(&rebase, &on_branch(), None),
        Some(Action::ResetHard { id: "c3".into() })
    );
    let commit = Action::Commit {
        message: "s".into(),
        amend: false,
        no_verify: false,
    };
    assert_eq!(
        undo(&commit, &on_branch(), None),
        Some(Action::ResetSoft { id: "c3".into() })
    );
    // A soft reset goes back the same way: what it staged returns into its commits.
    let soft = Action::ResetSoft { id: "c1".into() };
    assert_eq!(
        undo(&soft, &on_branch(), None),
        Some(Action::ResetSoft { id: "c3".into() })
    );
}

#[test]
fn takes_a_pick_back_off_the_branch_it_went_onto() {
    let here = Action::CherryPickOnto {
        id: "c1".into(),
        branch: "main".into(),
    };
    assert_eq!(
        undo(&here, &on_branch(), None),
        Some(Action::ResetHard { id: "c3".into() })
    );
    let there = Action::CherryPickOnto {
        id: "c1".into(),
        branch: "release".into(),
    };
    assert_eq!(undo(&there, &on_branch(), None), None);
    assert_eq!(
        undo(&there, &on_branch(), Some("c9")),
        Some(Action::DropTip {
            branch: "release".into(),
            id: "c9".into()
        })
    );
}

#[test]
fn moves_an_updated_branch_back_where_it_was() {
    let update = Action::UpdateBranch {
        branch: "main".into(),
        from: "origin/main".into(),
        tip: "c1".into(),
    };
    // Quick, and it changes no files: nothing to show while it runs, or put aside.
    let info = update.info();
    assert_eq!(info.running, None);
    assert!(!info.retryable && info.rewrites.is_none());
    assert_eq!(
        undo(&update, &on_branch(), Some("c4")),
        Some(Action::MoveBranch {
            branch: "main".into(),
            from: "c4".into(),
            to: "c1".into()
        })
    );
    // It was up to date already: nothing moved.
    assert_eq!(undo(&update, &on_branch(), None), None);
}

#[test]
fn puts_back_what_was_discarded() {
    assert_eq!(
        undo(
            &Action::DiscardAll,
            &on_branch(),
            Some("refs/tributary/discarded/1")
        ),
        Some(Action::RestoreDiscarded {
            reference: "refs/tributary/discarded/1".into()
        })
    );
}

#[test]
fn undoes_stash_and_retry_the_same_way_but_not_a_commit() {
    let retried = Action::StashAndRetry {
        action: Box::new(Action::CheckoutBranch {
            name: "feat".into(),
        }),
        include_untracked: true,
    };
    assert_eq!(
        undo(&retried, &on_branch(), None),
        Some(Action::StashAndRetry {
            action: Box::new(Action::CheckoutBranch {
                name: "main".into()
            }),
            include_untracked: true,
        })
    );
    let commit = Action::StashAndRetry {
        action: Box::new(Action::Commit {
            message: "s".into(),
            amend: false,
            no_verify: false,
        }),
        include_untracked: false,
    };
    assert_eq!(undo(&commit, &on_branch(), None), None);
    assert_eq!(
        undo(
            &Action::Fetch {
                background: false,
                update_others: false
            },
            &on_branch(),
            None
        ),
        None
    );
}

#[test]
fn says_which_actions_change_only_what_is_uncommitted() {
    let paths = || vec!["notes.txt".to_owned()];
    let only = [
        Action::Stage { paths: paths() },
        Action::StageIgnored { paths: paths() },
        Action::StageAll,
        Action::Unstage { paths: paths() },
        Action::ApplyLines {
            file: "notes.txt".into(),
            mode: crate::actions::LineMode::Discard,
            added: vec![1],
            removed: vec![],
        },
    ];
    for action in only {
        assert!(action.info().changes_only, "{action:?}");
    }
    // Unstaging everything forgets a squashed merge's message; discarding keeps a stash; a
    // commit is a new row.
    let more = [
        Action::UnstageAll,
        Action::DiscardFiles { paths: paths() },
        Action::DiscardAll,
        Action::Commit {
            message: "Fix the door".into(),
            amend: false,
            no_verify: false,
        },
        Action::Pull,
    ];
    for action in more {
        assert!(!action.info().changes_only, "{action:?}");
    }
}

#[test]
fn deleting_branches_is_a_push_only_when_some_are_on_a_remote() {
    let tip = |on_remote: Option<&str>| super::super::BranchTip {
        name: "feat/x".into(),
        id: "a".into(),
        remote: None,
        merge: None,
        on_remote: on_remote.map(Into::into),
    };
    let here = Action::DeleteBranches {
        branches: vec![tip(None)],
    };
    assert!(here.info().running.is_none() && !here.info().remote);
    let both = Action::DeleteBranches {
        branches: vec![tip(None), tip(Some("origin"))],
    };
    let info = both.info();
    assert_eq!(info.running, Some(Running::Push));
    assert_eq!(info.label.as_deref(), Some("Deleting branches"));
    assert!(info.remote && info.cancellable && info.rewrites.is_none());
    let back = Action::RestoreBranches {
        branches: vec![tip(Some("origin"))],
    };
    assert_eq!(back.info().label.as_deref(), Some("Restoring branches"));
}
