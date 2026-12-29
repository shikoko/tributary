//! Codeberg and other Forgejo servers, and Gitea's. These need a server, so a plain `cargo
//! test` leaves them out: the `codeberg_` ones read a public repository on Codeberg, without
//! signing in (`cargo test --test forgejo -- --ignored codeberg_`); the `server_` ones sign in
//! to a Forgejo server of their own and write to it, and the `gitea_` ones to a Gitea server
//! (see `.github/scripts/forgejo.sh`, and docs/development.md).

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::time::{Duration, Instant};

use common::TempRepo;
use reqwest::Method;
use serde_json::{Value, json};
use tributary_lib::ci;
use tributary_lib::forgejo::account;
use tributary_lib::github::{CheckState, Forge, open_requests};
use tributary_lib::issues::{Tracker, TrackerKind};
use tributary_lib::repo_account::{self, Access, ChosenBy, KnownAccount};
use tributary_lib::requests::{
    Mergeable, NewRequest, RequestChange, RequestState, ReviewState, change_request,
    create_request, request_details,
};
use tributary_lib::reviews::{self, MergeMethod, MergeRequestOptions, ReviewVerdict};

#[path = "forgejo/actions.rs"]
mod actions;
#[path = "forgejo/changing.rs"]
mod changing;
#[path = "forgejo/codeberg.rs"]
mod codeberg;
#[path = "forgejo/from_a_clone.rs"]
mod from_a_clone;
#[path = "forgejo/gitea.rs"]
mod gitea;
#[path = "forgejo/lines.rs"]
mod lines;
#[path = "forgejo/runs.rs"]
mod runs;
#[path = "forgejo/server.rs"]
mod server;

use server::Server;

/// The app's work, waited for.
fn wait<T>(work: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(work)
}
