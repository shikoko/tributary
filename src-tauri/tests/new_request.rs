//! What a new pull request for a branch would bring into each branch it could go into: read
//! again when another one is picked in its window than the one suggested.

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::TempRepo;
use tributary_lib::requests::{RequestChanges, request_changes};

fn changes(repo: &TempRepo, branch: &str, local: Option<&str>, base: &str) -> RequestChanges {
    tauri::async_runtime::block_on(request_changes(
        repo.path(),
        "origin".into(),
        branch.into(),
        local.map(str::to_owned),
        base.into(),
    ))
    .unwrap()
}

fn summaries(changes: &RequestChanges) -> Vec<&str> {
    changes
        .commits
        .iter()
        .map(|commit| commit.summary.as_str())
        .collect()
}

/// main with one commit, dev three, and feature/cleanup made from dev with one more, all
/// pushed: as in the report, where the window started on main and stayed there.
fn main_dev_and_a_feature(name: &str) -> (TempRepo, TempRepo) {
    let remote = TempRepo::bare(&format!("{name}-remote.git"));
    let mut work = TempRepo::new(name);
    work.git(&["remote", "add", "origin", remote.url()]);
    std::fs::write(
        work.path().join("CODEOWNERS"),
        "menu.txt @maya\ndoor.txt @maya\nhall.txt @theo\n",
    )
    .unwrap();
    work.git(&["add", "CODEOWNERS"]);
    work.commit("readme.md", "Start");
    work.git(&["switch", "-q", "-c", "dev"]);
    work.commit("menu.txt", "Add a menu");
    work.commit("door.txt", "Add a door");
    work.git(&["switch", "-q", "-c", "feature/cleanup"]);
    work.commit("hall.txt", "Tidy the hall\n\nMoved the coats.");
    work.git(&["push", "-q", "origin", "main", "dev", "feature/cleanup"]);
    (remote, work)
}

#[test]
fn reads_the_commits_for_the_branch_picked() {
    let (_remote, work) = main_dev_and_a_feature("request-picked");

    let into_main = changes(&work, "feature/cleanup", Some("feature/cleanup"), "main");
    assert_eq!(
        summaries(&into_main),
        ["Add a menu", "Add a door", "Tidy the hall"]
    );
    assert_eq!(into_main.owners, ["@maya", "@theo"]);
    assert_eq!(into_main.unpushed, 0);

    // Only the branch's own commit goes into dev, with its message's body.
    let into_dev = changes(&work, "feature/cleanup", Some("feature/cleanup"), "dev");
    assert_eq!(summaries(&into_dev), ["Tidy the hall"]);
    assert_eq!(into_dev.commits[0].body, "Moved the coats.");
    assert_eq!(into_dev.owners, ["@theo"]);
    assert_eq!(into_dev.unpushed, 0);

    // The same for a branch that's only on the remote (no local branch for it).
    let theirs = changes(&work, "feature/cleanup", None, "dev");
    assert_eq!(summaries(&theirs), ["Tidy the hall"]);
}

#[test]
fn counts_commits_still_to_push_for_the_branch_picked() {
    let (_remote, mut work) = main_dev_and_a_feature("request-unpushed");

    // A commit on the branch that isn't pushed yet: in the request once it's pushed first,
    // whichever branch it goes into.
    work.commit("lamp.txt", "Add a lamp");
    let into_dev = changes(&work, "feature/cleanup", Some("feature/cleanup"), "dev");
    assert_eq!(summaries(&into_dev), ["Tidy the hall", "Add a lamp"]);
    assert_eq!(into_dev.unpushed, 1);
    assert_eq!(
        changes(&work, "feature/cleanup", Some("feature/cleanup"), "main").unpushed,
        1
    );

    // A branch not on the remote yet: all it would push, counted from the branch picked.
    work.git(&["switch", "-q", "-c", "feature/porch", "dev"]);
    work.commit("porch.txt", "Add a porch");
    let into_main = changes(&work, "feature/porch", Some("feature/porch"), "main");
    assert_eq!(
        summaries(&into_main),
        ["Add a menu", "Add a door", "Add a porch"]
    );
    assert_eq!(into_main.unpushed, 3);
    let into_dev = changes(&work, "feature/porch", Some("feature/porch"), "dev");
    assert_eq!(summaries(&into_dev), ["Add a porch"]);
    assert_eq!(into_dev.unpushed, 1);
}

#[test]
fn brings_nothing_into_a_branch_that_isnt_there() {
    let (_remote, work) = main_dev_and_a_feature("request-gone");
    let gone = changes(&work, "feature/cleanup", Some("feature/cleanup"), "release");
    assert!(gone.commits.is_empty());
    assert!(gone.owners.is_empty());
}
