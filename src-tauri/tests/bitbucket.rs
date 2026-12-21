//! Bitbucket Cloud, against a stand-in for Bitbucket's API on this computer: it answers as
//! Bitbucket does (with answers recorded from Bitbucket, in `tests/bitbucket/`), and keeps
//! every request it was sent, to check what the app asked for and sent. The app is pointed
//! at it with `TRIBUTARY_BITBUCKET_API`, which only a debug build reads.
//!
//! The tests against Bitbucket itself are in `bitbucket_live.rs`.

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use base64::Engine;
use common::TempRepo;
use serde_json::{Value, json};
use tributary_lib::bitbucket::account;
use tributary_lib::github::{CheckState, Forge, open_requests};
use tributary_lib::requests::{
    Mergeable, NewRequest, RequestChange, RequestState, ReviewState, change_request,
    create_request, recent_requests, request_details,
};
use tributary_lib::reviews::{self, LineSide, MergeMethod, MergeRequestOptions, ReviewVerdict};

#[path = "bitbucket/answers.rs"]
mod answers;
#[path = "bitbucket/opening.rs"]
mod opening;
#[path = "bitbucket/pipelines.rs"]
mod pipelines;
#[path = "bitbucket/reviewing.rs"]
mod reviewing;
#[path = "bitbucket/signing_in.rs"]
mod signing_in;
#[path = "bitbucket/stand_in.rs"]
mod stand_in;

use answers::answer;
use stand_in::{Asked, Ended, Reply, StandIn, Switches, error, paths, recorded, reply};

const MAYA: &str = "{8f3d2c1a-6b7e-4d5f-9a0b-1c2d3e4f5a6b}";
const LENA: &str = "{2a4c6e8f-1b3d-4f5a-8c7e-9d0b1a2c3e4f}";
const SAM: &str = "{5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9}";
const GOOD: &str = "ATATT3x-good-token";
const NO_USER_SCOPE: &str = "ATATT3x-no-account-scope";
const NO_PULL_SCOPE: &str = "ATATT3x-no-pullrequest-scope";
const ROOT: &str = "/repositories/northwind/atlas-ui";
/// The commit whose pipeline (#189) failed, in the stand-in.
const PIPELINE_COMMIT: &str = "fdd0efb820730333c541a6828dcf06a944d9ae6f";

/// The app's work, waited for.
fn wait<T>(work: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(work)
}

/// Every step from a clone of a public repository to merging a pull request, in one test:
/// each step needs the one before, and the app keeps what Bitbucket said for a while.
#[test]
fn from_a_clone_to_merging() {
    common::sign_ins_kept_apart();
    let bitbucket = StandIn::start();
    // SAFETY: before the test runs the app's code, which reads it only through
    // `std::env::var`; this file's only test.
    #[allow(unsafe_code)]
    unsafe {
        std::env::set_var("TRIBUTARY_BITBUCKET_API", &bitbucket.root);
    }
    let api_host = bitbucket.root.trim_start_matches("http://").to_owned();
    let mut repo = TempRepo::new("bitbucket-stand-in");
    repo.git(&[
        "remote",
        "add",
        "origin",
        "git@ssh.bitbucket.org:northwind/atlas-ui.git",
    ]);
    repo.commit("README.md", "First");

    signing_in::signed_out(&bitbucket, &repo);
    signing_in::signing_in(&bitbucket, &repo, &api_host);
    reviewing::a_pull_request(&bitbucket, &repo);
    opening::opening_one(&bitbucket, &repo);
    pipelines::pipelines(&bitbucket, &repo);
    signing_in::refused_and_signed_out(&bitbucket, &repo);
}
