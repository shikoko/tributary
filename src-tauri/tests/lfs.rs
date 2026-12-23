//! Git LFS: upload progress, file locks (against a small fake LFS server), big files, cleaning up.

// Test helpers may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::process::Command;

use common::{TempRepo, lfs_installed, remote_turn, run, with_identity};
use tributary_lib::actions::{Action, CloneOptions, LockRef};
use tributary_lib::git::{self, Progress};
use tributary_lib::{actions, locks};

#[path = "lfs/downloads.rs"]
mod downloads;
#[path = "lfs/locking.rs"]
mod locking;
#[path = "lfs/sizes.rs"]
mod sizes;
#[path = "lfs/storage.rs"]
mod storage;
#[path = "lfs/transfers.rs"]
mod transfers;
