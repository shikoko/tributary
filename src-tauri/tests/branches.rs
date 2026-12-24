//! Branches and tags: checking out, creating, deleting, renaming, resetting, pruning, backups.

// Test helpers may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{TempRepo, outcome, remote_turn, run, with_identity};
use tributary_lib::actions::{Action, BackupEvent, BranchTip};
use tributary_lib::{actions, repo};

#[path = "branches/backups.rs"]
mod backups;
#[path = "branches/checkouts.rs"]
mod checkouts;
#[path = "branches/moving.rs"]
mod moving;
#[path = "branches/pruning.rs"]
mod pruning;
#[path = "branches/pushing.rs"]
mod pushing;

fn restore(repo: &TempRepo, reference: &str) -> Result<String, String> {
    run(
        repo,
        Action::RestoreBackup {
            reference: reference.into(),
        },
    )
}

fn find_backup(repo: &TempRepo, event: BackupEvent) -> actions::Backup {
    actions::backups(repo.path())
        .unwrap()
        .into_iter()
        .find(|b| b.event == event)
        .unwrap_or_else(|| panic!("no {event:?} backup"))
}
