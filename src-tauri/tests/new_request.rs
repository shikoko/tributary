//! What a new pull request for a branch would bring into each branch it could go into: read
//! again when another one is picked in its window than the one suggested. And which one its
//! window starts on: the long-lived branch it was made from, else the remote's default.

// Test code may panic: a failed setup fails the test.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::TempRepo;
use tributary_lib::requests::{RequestChanges, request_bases, request_changes};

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

/// The branch the window starts on.
fn starts_on(repo: &TempRepo, branch: &str, local: Option<&str>) -> Option<String> {
    request_bases(repo.path(), "origin", branch, local)
        .unwrap()
        .1
}

#[test]
fn starts_on_the_branch_it_was_made_from() {
    let (_remote, mut work) = main_dev_and_a_feature("request-start");
    let (bases, base) = request_bases(
        work.path(),
        "origin",
        "feature/cleanup",
        Some("feature/cleanup"),
    )
    .unwrap();
    assert_eq!(bases, ["dev", "feature/cleanup", "main"]);
    assert_eq!(base.as_deref(), Some("dev"));
    // The same for a branch that's only on the remote.
    assert_eq!(
        starts_on(&work, "feature/cleanup", None).as_deref(),
        Some("dev")
    );

    // Made from main while dev is ahead of it: main, not dev.
    work.git(&["switch", "-q", "-c", "fix/door", "main"]);
    work.commit("door.txt", "Make the door creak");
    work.git(&["push", "-q", "origin", "fix/door"]);
    assert_eq!(
        starts_on(&work, "fix/door", Some("fix/door")).as_deref(),
        Some("main")
    );

    // Made from a release branch, and not pushed yet.
    work.git(&["switch", "-q", "-c", "release/1.2", "main"]);
    work.commit("version.txt", "Version 1.2");
    work.git(&["push", "-q", "origin", "release/1.2"]);
    work.git(&["switch", "-q", "-c", "fix/crash", "release/1.2"]);
    work.commit("crash.txt", "Don't crash on an empty save");
    assert_eq!(
        starts_on(&work, "fix/crash", Some("fix/crash")).as_deref(),
        Some("release/1.2")
    );
}

#[test]
fn doesnt_start_on_another_feature_branch() {
    let (_remote, mut work) = main_dev_and_a_feature("request-stacked");
    // Made from someone else's branch, which was made from this one: it looks closest, but
    // the request goes where this branch was made from.
    work.git(&["switch", "-q", "-c", "feature/coats", "feature/cleanup"]);
    work.commit("coats.txt", "Hang the coats");
    work.git(&["push", "-q", "origin", "feature/coats"]);
    work.git(&["switch", "-q", "feature/cleanup"]);
    work.commit("rug.txt", "Lay a rug");
    assert_eq!(
        starts_on(&work, "feature/cleanup", Some("feature/cleanup")).as_deref(),
        Some("dev")
    );
}

#[test]
fn starts_on_the_default_branch_when_it_cant_tell() {
    let (_remote, work) = main_dev_and_a_feature("request-merged");
    // Everything on it is in dev already, and dev's commits aren't in main.
    work.git(&["switch", "-q", "-c", "chore/same", "dev"]);
    work.git(&["push", "-q", "origin", "chore/same"]);
    assert_eq!(
        starts_on(&work, "chore/same", Some("chore/same")).as_deref(),
        Some("main")
    );
    // Already in every branch.
    work.git(&["switch", "-q", "-c", "chore/old", "main"]);
    work.git(&["push", "-q", "origin", "chore/old"]);
    assert_eq!(
        starts_on(&work, "chore/old", Some("chore/old")).as_deref(),
        Some("main")
    );
}

#[test]
fn starts_on_a_default_branch_of_any_name() {
    let remote = TempRepo::bare("request-production-remote.git");
    let mut work = TempRepo::new("request-production");
    work.git(&["remote", "add", "origin", remote.url()]);
    work.git(&["switch", "-q", "-c", "production"]);
    work.commit("readme.md", "Start");
    work.git(&["switch", "-q", "-c", "dev"]);
    work.commit("menu.txt", "Add a menu");
    work.git(&["switch", "-q", "-c", "fix/typo", "production"]);
    work.commit("readme.md", "Fix a typo");
    work.git(&["push", "-q", "origin", "production", "dev", "fix/typo"]);
    work.git(&["remote", "set-head", "origin", "production"]);
    // Both get one commit; production is the default.
    assert_eq!(
        starts_on(&work, "fix/typo", Some("fix/typo")).as_deref(),
        Some("production")
    );
}
