//! The index is refreshed in the background after the changes are read, with its lock held
//! for a moment: a git command run by anyone at that moment would fail.

use std::time::{Duration, Instant, SystemTime};

use super::*;

/// How long the index is left alone after the changes are read (`repo::status::refresh`).
const LEFT_ALONE: Duration = Duration::from_secs(2);

/// A repository whose index is out of date: its files were written again as they were, so
/// they have to be read to tell.
fn touched(name: &str) -> TempRepo {
    let mut repo = TempRepo::new(name);
    repo.commit("a.txt", "one");
    repo.commit("b.txt", "two");
    std::thread::sleep(Duration::from_millis(20));
    std::fs::write(repo.path().join("a.txt"), "one").unwrap();
    repo
}

fn index_written(repo: &TempRepo) -> SystemTime {
    let index = repo.path().join(".git/index");
    index.metadata().unwrap().modified().unwrap()
}

#[test]
fn the_index_is_left_alone_right_after_reading_the_changes() {
    let repo = touched("refresh-later");
    let before = index_written(&repo);
    let read = Instant::now();
    assert!(repo::uncommitted_changes(repo.path()).unwrap().is_none());
    while read.elapsed() < LEFT_ALONE / 2 {
        let written = index_written(&repo);
        // On a machine so slow that it's over, it may have been.
        assert!(
            written == before || read.elapsed() >= LEFT_ALONE,
            "refreshed after {:?}",
            read.elapsed()
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    // And then it's refreshed, once.
    while index_written(&repo) == before {
        assert!(read.elapsed() < Duration::from_secs(20), "never refreshed");
        std::thread::sleep(Duration::from_millis(25));
    }
}

#[test]
fn an_index_changed_since_isnt_refreshed() {
    let repo = touched("refresh-changed");
    repo::uncommitted_changes(repo.path()).unwrap();
    // A script goes on, in a terminal.
    std::fs::write(repo.path().join("b.txt"), "three").unwrap();
    repo.git(&["add", "b.txt"]);
    let staged = index_written(&repo);
    std::thread::sleep(LEFT_ALONE + Duration::from_secs(1));
    assert_eq!(index_written(&repo), staged);
}
