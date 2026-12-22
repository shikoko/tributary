use super::*;

/// A folder of its own for a test, with a repository in it that has a commit.
fn repository(name: &str) -> (PathBuf, Git) {
    let folder =
        std::env::temp_dir().join(format!("tributary-turns-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    let workdir = folder.join("repo");
    std::fs::create_dir_all(&workdir).unwrap();
    let git = Git::find(workdir).unwrap();
    git.run(&["init", "--quiet"]).unwrap();
    git.run(&[
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "commit",
        "--quiet",
        "--allow-empty",
        "--no-gpg-sign",
        "--message=First",
    ])
    .unwrap();
    (folder, git)
}

const NEVER: &dyn Fn() -> bool = &|| false;
const FETCH: &[&str] = &["fetch", "--all"];

#[test]
fn a_second_fetch_waits_for_the_first_to_end() {
    let (folder, git) = repository("waits");
    let turn = git.in_background().take_turn(FETCH, NEVER);
    assert!(turn.is_some());
    let started = Instant::now();
    let release = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(300));
        drop(turn);
    });
    let second = git.take_turn(&["pull", "--no-edit"], NEVER);
    assert!(second.is_some());
    assert!(started.elapsed() >= Duration::from_millis(250));
    release.join().unwrap();

    // It has the turn now, until it's dropped.
    let short = Duration::from_millis(100);
    assert!(git.take_turn_within(short, NEVER).is_none());
    drop(second);
    assert!(git.take_turn_within(short, NEVER).is_some());
    let _ = std::fs::remove_dir_all(&folder);
}

#[test]
fn another_repository_doesnt_wait_and_another_working_tree_does() {
    let (folder, git) = repository("shared");
    let (other_folder, other) = repository("other");
    let tree = folder.join("tree");
    git.run(&["worktree", "add", "--quiet", tree.to_str().unwrap()])
        .unwrap();
    let tree = Git::find(tree).unwrap();
    let _turn = git.take_turn(FETCH, NEVER).unwrap();

    let short = Duration::from_millis(100);
    assert!(other.take_turn_within(short, NEVER).is_some());
    // The working trees of one repository share its remote branches.
    assert!(tree.take_turn_within(short, NEVER).is_none());
    let _ = std::fs::remove_dir_all(&folder);
    let _ = std::fs::remove_dir_all(&other_folder);
}

#[test]
fn stops_waiting_when_cancelled_or_after_the_longest_wait() {
    let (folder, git) = repository("stops");
    let turn = git.take_turn(FETCH, NEVER).unwrap();
    let started = Instant::now();
    let cancelled = || started.elapsed() > Duration::from_millis(150);
    assert!(git.take_turn(FETCH, &cancelled).is_none());
    assert!(started.elapsed() < Duration::from_secs(5));

    let short = Duration::from_millis(100);
    assert!(git.take_turn_within(short, NEVER).is_none());
    // Neither took the turn away from the one that has it.
    assert!(git.take_turn_within(short, NEVER).is_none());
    drop(turn);
    assert!(git.take_turn_within(short, NEVER).is_some());
    let _ = std::fs::remove_dir_all(&folder);
}

#[test]
fn only_fetches_and_pulls_take_turns() {
    for args in [
        &["fetch", "--all", "--no-prune", "--quiet"][..],
        &["pull", "--no-edit", "--progress"],
        &["-c", "credential.helper=", "fetch", "origin"],
    ] {
        assert!(fetches(args), "{args:?}");
    }
    for args in [
        &["push", "origin", "fetch"][..],
        &["lfs", "fetch", "origin"],
        &["lfs", "pull"],
        &["clone", "https://example.com/fetch"],
        &["merge", "--ff-only", "@{upstream}"],
        &[],
    ] {
        assert!(!fetches(args), "{args:?}");
    }

    // So a push isn't held up by a fetch.
    let (folder, git) = repository("push");
    let _turn = git.take_turn(FETCH, NEVER).unwrap();
    let started = Instant::now();
    assert!(git.take_turn(&["push", "origin"], NEVER).is_none());
    assert!(started.elapsed() < Duration::from_secs(1));
    let _ = std::fs::remove_dir_all(&folder);
}

/// What git says when another fetch moved origin/develop first.
const OVERTAKEN: &str = "error: cannot lock ref 'refs/remotes/origin/develop': is at \
    758a0e5fe18b0b0ddb40d45912e8c76f5f517aa8 but expected cb8c930f02bf63b606d7b3e50e4e2993bf4b5c82\n\
    From https://example.com/notebook\n \
    ! cb8c930f..758a0e5f  develop -> origin/develop  (unable to update local ref)";

#[test]
fn knows_when_another_program_moved_a_remote_branch() {
    for message in [
        OVERTAKEN,
        "error: cannot lock ref 'refs/remotes/origin/new': reference already exists",
        "error: cannot lock ref 'refs/remotes/origin/main': Unable to create \
         '/notebook/.git/refs/remotes/origin/main.lock': File exists.",
        "From ../remote\nerror: fetching ref refs/remotes/origin/main failed: incorrect old value provided",
    ] {
        assert!(overtaken(message), "{message}");
    }
    for message in [
        "",
        "fatal: unable to access 'https://example.com/': Could not resolve host: example.com",
        // Something is really in the way: running it again changes nothing.
        "error: cannot lock ref 'refs/remotes/origin/a/b': 'refs/remotes/origin/a' exists; \
         cannot create 'refs/remotes/origin/a/b'",
        // A pull's merge, not its fetch: part of it is done.
        "error: cannot lock ref 'HEAD': is at 758a0e5f but expected cb8c930f",
        // The server's own.
        "remote: error: cannot lock ref 'refs/remotes/x': is at 758a0e5f but expected cb8c930f",
    ] {
        assert!(!overtaken(message), "{message}");
    }
}

#[test]
fn runs_an_overtaken_fetch_once_more() {
    let tries = std::cell::Cell::new(0);
    let failing_until = |good: u32, message: &str| {
        tries.set(tries.get() + 1);
        match tries.get() {
            now if now >= good => Ok(now),
            _ => Err(Error::Git(message.to_owned())),
        }
    };
    let run = |args: &[&str], good: u32, message: &str| {
        tries.set(0);
        let result = again_if_overtaken(args, || failing_until(good, message));
        (result.is_ok(), tries.get())
    };
    assert_eq!(run(FETCH, 1, OVERTAKEN), (true, 1));
    assert_eq!(run(FETCH, 2, OVERTAKEN), (true, 2));
    assert_eq!(run(&["pull"], 2, OVERTAKEN), (true, 2));
    // Not over and over, and not for another reason or another command.
    assert_eq!(run(FETCH, 3, OVERTAKEN), (false, 2));
    assert_eq!(run(FETCH, 2, "fatal: no such remote"), (false, 1));
    assert_eq!(run(&["push"], 2, OVERTAKEN), (false, 1));
}
