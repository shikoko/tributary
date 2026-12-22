//! Fetching, pulling, pushing and cloning, with progress, cancelling and the activity log.

mod common;

use common::{TempRepo, failure, outcome, remote_turn, run, with_identity};
use tributary_lib::actions::{Action, CloneOptions};
use tributary_lib::error::ErrorKind;
use tributary_lib::github::Forge;
use tributary_lib::{actions, git, repo, settings_repo};

#[path = "remote/cloning.rs"]
mod cloning;
#[path = "remote/counting.rs"]
mod counting;
#[path = "remote/fetching.rs"]
mod fetching;
#[path = "remote/pushing.rs"]
mod pushing;
#[path = "remote/remotes.rs"]
mod remotes;
#[path = "remote/turns.rs"]
mod turns;
