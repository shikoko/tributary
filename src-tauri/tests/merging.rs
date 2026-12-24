//! Merging, rebasing, cherry-picking and reverting, and resolving their conflicts.

mod common;

use common::{TempRepo, files, head, outcome, parents, read, run, stash_count, with_identity};
use tributary_lib::actions::{Action, MergeMode, Side};
use tributary_lib::repo::{FileStatus, OperationKind};
use tributary_lib::{actions, repo};

#[path = "merging/conflicted_files.rs"]
mod conflicted_files;
#[path = "merging/conflicts.rs"]
mod conflicts;
#[path = "merging/edits.rs"]
mod edits;
#[path = "merging/merges.rs"]
mod merges;
#[path = "merging/picks.rs"]
mod picks;
#[path = "merging/rewrites.rs"]
mod rewrites;
#[path = "merging/stacks.rs"]
mod stacks;
