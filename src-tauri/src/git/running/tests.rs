use std::process::Stdio;

use super::*;

/// A git waiting for input until it's stopped.
fn waiting_git() -> Command {
    let mut git = crate::host::program("git");
    git.args(["hash-object", "--stdin"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    git
}

#[test]
fn cancels_only_the_repository_asked_for() {
    let dir = std::env::temp_dir().join(format!("tributary-cancel-{}", std::process::id()));
    let (one, two) = (dir.join("one"), dir.join("two"));
    std::fs::create_dir_all(&one).unwrap();
    std::fs::create_dir_all(two.join("submodule")).unwrap();
    let first = Running::start(&one);
    assert!(first.spawn(&mut waiting_git()).unwrap().is_some());
    // In the second's submodule.
    let second = Running::start(&two.join("submodule"));
    assert!(second.spawn(&mut waiting_git()).unwrap().is_some());

    assert!(cancel(Some(&two)));
    assert!(second.cancelled());
    assert!(second.0.child().as_mut().unwrap().wait().is_ok());
    assert!(!first.cancelled());
    assert!(first.exited().unwrap().is_none());

    // Only this test's: others may be running git at the same time.
    let _ = first.0.child().as_mut().unwrap().kill();
    let _ = first.0.child().as_mut().unwrap().wait();
    drop((first, second));
    assert!(!cancel(Some(&dir)), "nothing left to cancel");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn one_cancelled_before_its_git_started_never_starts_it() {
    let dir = std::env::temp_dir().join(format!("tributary-cancel-early-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let running = Running::start(&dir);
    assert!(cancel(Some(&dir)), "one waiting for its turn counts");
    assert!(running.spawn(&mut waiting_git()).unwrap().is_none());
    assert!(running.0.child().is_none());
    let _ = std::fs::remove_dir_all(&dir);
}
