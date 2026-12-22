//! Fetches at the same time in one repository: one you ask for while the background one runs
//! waits for it, and one another program's fetch overtook runs again.

use std::path::PathBuf;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use super::*;

const BACKGROUND: Action = Action::Fetch {
    background: true,
    update_others: false,
};
const PRESSED: Action = Action::Fetch {
    background: false,
    update_others: false,
};

/// The time, as the activity log has it.
fn now() -> u64 {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    now.unwrap().as_millis() as u64
}

/// Every fetch worked, and none started before the one before it had ended.
fn one_at_a_time(fetches: &[git::LogEntry]) {
    assert!(fetches.iter().all(|fetch| fetch.success), "{fetches:?}");
    for pair in fetches.windows(2) {
        let ended = pair[0].started + pair[0].duration_ms;
        assert!(pair[1].started >= ended, "{pair:?}");
    }
}

/// Alice, who pushes to a remote, and Bob, whose clone fetches from it.
struct Team {
    alice: TempRepo,
    bob: TempRepo,
    _remote: TempRepo,
}

impl Team {
    fn new(name: &str) -> Self {
        let remote = TempRepo::bare(&format!("{name}-remote.git"));
        let mut alice = TempRepo::new(&format!("{name}-alice"));
        alice.git(&["remote", "add", "origin", remote.url()]);
        alice.commit("a.txt", "First");
        alice.git(&["push", "--quiet", "origin", "main"]);
        let bob = TempRepo::clone_of(&format!("{name}-bob"), &remote);
        with_identity(&bob);
        Team {
            alice,
            bob,
            _remote: remote,
        }
    }

    /// Alice pushes another commit to main, and opens a pull request with it.
    fn push(&mut self, name: &str) -> String {
        let id = self.alice.commit(&format!("{name}.txt"), name);
        let request = "main:refs/pull/7/head";
        self.alice
            .git(&["push", "--quiet", "--force", "origin", "main", request]);
        id
    }

    /// Bob's git directory's file `name`.
    fn file(&self, name: &str) -> PathBuf {
        self.bob.path().join(".git").join(name)
    }

    /// The remote takes `seconds` to answer Bob, noting that he asked.
    fn answer_after(&self, seconds: f32) {
        let asked = self.file("asked");
        let slowly = format!(
            "touch '{}'; sleep {seconds}; git-upload-pack",
            asked.display()
        );
        self.bob
            .git(&["config", "remote.origin.uploadpack", &slowly]);
    }

    /// Bob's background fetch, once it's waiting for the remote's answer.
    fn background_fetch(&self) -> JoinHandle<Result<String, String>> {
        let asked = self.file("asked");
        let _ = std::fs::remove_file(&asked);
        let path = self.bob.path().to_owned();
        let fetch =
            std::thread::spawn(move || actions::run(&path, BACKGROUND).map_err(|e| e.to_string()));
        let started = Instant::now();
        while !asked.exists() {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "it never asked"
            );
            std::thread::sleep(Duration::from_millis(10));
        }
        fetch
    }

    /// The fetches and pulls run in Bob's repository, oldest first.
    fn fetches(&self) -> Vec<git::LogEntry> {
        let folder = self.bob.path().canonicalize().unwrap();
        git::activity()
            .into_iter()
            .filter(|entry| {
                PathBuf::from(&entry.folder).canonicalize().ok().as_ref() == Some(&folder)
            })
            .filter(|entry| matches!(entry.args[0].as_str(), "fetch" | "pull"))
            .collect()
    }

    /// Another program fetches in Bob's repository in the middle of his next fetch: after it
    /// read where his remote branches are, and before it moves them.
    #[cfg(unix)]
    fn overtake_next_fetch(&self) {
        use std::os::unix::fs::PermissionsExt;
        let (hook, done) = (self.file("overtake.sh"), self.file("overtaken"));
        let _ = std::fs::remove_file(&done);
        let script = format!(
            "#!/bin/sh\n\
             if [ ! -e '{done}' ]; then\n\
             \ttouch '{done}'\n\
             \tenv -u GIT_DIR -u GIT_CONFIG_PARAMETERS git -C '{bob}' fetch --quiet \
             --upload-pack git-upload-pack origin </dev/null >/dev/null\n\
             fi\n\
             exec \"$@\"\n",
            done = done.display(),
            bob = self.bob.path().display(),
        );
        std::fs::write(&hook, script).unwrap();
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
        // Run as the server packs what to send, which is after the branches were compared.
        let serve = format!(
            "git -c uploadpack.packObjectsHook='{}' upload-pack",
            hook.display()
        );
        self.bob
            .git(&["config", "remote.origin.uploadpack", &serve]);
    }
}

#[test]
fn a_fetch_waits_for_the_background_one_and_shows_as_running() {
    let _turn = remote_turn();
    let mut team = Team::new("turns-fetch");
    let new = team.push("second");
    team.answer_after(1.0);
    let background = team.background_fetch();

    let shown = std::cell::Cell::new(None);
    let outcome = actions::run_with_progress(team.bob.path(), PRESSED, &|progress| {
        if shown.get().is_none() {
            assert_eq!(progress.phase, "Connecting");
            shown.set(Some(now()));
        }
    });
    assert_eq!(outcome.unwrap().message, "Fetched from origin");
    assert_eq!(background.join().unwrap().unwrap(), "Fetched from origin");
    assert_eq!(team.bob.git(&["rev-parse", "origin/main"]), new);

    let fetches = team.fetches();
    let [first, second] = &fetches[..] else {
        panic!("{fetches:?}");
    };
    assert!(first.background && !second.background);
    one_at_a_time(&fetches);
    // Its progress showed while it waited, not once it ran.
    assert!(shown.get().unwrap() < first.started + first.duration_ms);
}

#[test]
fn whatever_else_fetches_waits_for_the_background_one_too() {
    let _turn = remote_turn();
    let mut team = Team::new("turns-others");
    team.answer_after(0.4);
    let request = Action::FetchRequest {
        remote: "origin".into(),
        number: 7,
        forge: Forge::GitHub,
        base: "main".into(),
        branch: None,
    };
    let latest = Action::FetchLatest {
        update_others: true,
    };
    for (name, action, brings) in [
        ("pull", Action::Pull, true),
        ("sync", Action::Sync, true),
        ("latest", latest, true),
        ("request", request, false),
        ("background", BACKGROUND, false),
    ] {
        let new = team.push(name);
        let background = team.background_fetch();
        let result = run(&team.bob, action);
        assert!(result.is_ok(), "{name}: {result:?}");
        assert_eq!(background.join().unwrap().unwrap(), "Fetched from origin");
        assert_eq!(team.bob.git(&["rev-parse", "origin/main"]), new, "{name}");
        // Brought into the branch that's checked out, when that's what was asked for.
        if brings {
            assert_eq!(team.bob.git(&["rev-parse", "main"]), new, "{name}");
        }
    }
    one_at_a_time(&team.fetches());
}

#[test]
fn a_background_fetch_waits_for_one_you_asked_for() {
    let _turn = remote_turn();
    let mut team = Team::new("turns-background");
    let new = team.push("second");
    team.answer_after(0.6);
    let path = team.bob.path().to_owned();
    let pressed = std::thread::spawn(move || actions::run(&path, PRESSED));
    let started = Instant::now();
    while !team.file("asked").exists() {
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "it never asked"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(run(&team.bob, BACKGROUND).unwrap(), "Fetched from origin");
    assert!(pressed.join().unwrap().is_ok());
    assert_eq!(team.bob.git(&["rev-parse", "origin/main"]), new);
    one_at_a_time(&team.fetches());
}

#[test]
fn cancelling_a_fetch_that_waits_leaves_the_background_one_running() {
    let _turn = remote_turn();
    let mut team = Team::new("turns-cancel");
    let new = team.push("second");
    team.answer_after(2.0);
    let background = team.background_fetch();
    let path = team.bob.path().to_owned();
    let pressed = std::thread::spawn(move || actions::run(&path, PRESSED));
    std::thread::sleep(Duration::from_millis(300));
    assert!(git::cancel(Some(team.bob.path())), "one was waiting");
    let result = pressed.join().unwrap();
    assert!(
        matches!(result, Err(tributary_lib::error::Error::Cancelled)),
        "{result:?}"
    );
    assert!(!background.is_finished(), "it stopped waiting");
    assert!(
        !git::cancel(Some(team.bob.path())),
        "nothing left to cancel"
    );

    assert_eq!(background.join().unwrap().unwrap(), "Fetched from origin");
    assert_eq!(team.bob.git(&["rev-parse", "origin/main"]), new);
    // The cancelled one never ran.
    assert_eq!(team.fetches().len(), 1);
}

#[cfg(unix)]
#[test]
fn a_fetch_another_program_overtook_runs_again() {
    let _turn = remote_turn();
    let mut team = Team::new("turns-overtaken");
    let latest = Action::FetchLatest {
        update_others: false,
    };
    for (name, action, brings) in [
        ("fetch", PRESSED, false),
        ("background", BACKGROUND, false),
        ("pull", Action::Pull, true),
        ("sync", Action::Sync, true),
        ("latest", latest, true),
    ] {
        let new = team.push(name);
        team.overtake_next_fetch();
        let before = team.fetches().len();
        let result = run(&team.bob, action);
        assert!(result.is_ok(), "{name}: {result:?}");
        assert_eq!(team.bob.git(&["rev-parse", "origin/main"]), new, "{name}");
        if brings {
            assert_eq!(team.bob.git(&["rev-parse", "main"]), new, "{name}");
        }
        // The one that was overtaken shows in the activity log as it went.
        let fetches = &team.fetches()[before..];
        assert!(!fetches[0].success, "{name} wasn't overtaken: {fetches:?}");
        assert!(fetches[0].output.contains("refs/remotes/origin/main"));
        assert!(
            fetches[1..].iter().all(|fetch| fetch.success),
            "{fetches:?}"
        );
    }
}
