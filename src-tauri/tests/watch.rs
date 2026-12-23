//! Noticing changes made outside the app.

mod common;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use common::{TempRepo, options, outcome, with_identity};
use tributary_lib::actions::{Action, LineMode};
use tributary_lib::repo;
use tributary_lib::watch::{Burst, Watching, stop, watch};

/// Wait up to two seconds for `count` to reach `at_least`.
fn reaches(count: &AtomicUsize, at_least: usize) -> bool {
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(2) {
        if count.load(Ordering::SeqCst) >= at_least {
            return true;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    false
}

#[test]
fn reports_changes_but_not_ignored_files() {
    let mut repo = TempRepo::new("watch");
    std::fs::write(repo.path().join(".gitignore"), "Saved/\n").unwrap();
    std::fs::create_dir_all(repo.path().join("Saved")).unwrap();
    repo.commit("notes.txt", "first");

    let state = Watching::default();
    let changes = Arc::new(AtomicUsize::new(0));
    let counter = changes.clone();
    watch(&state, repo.path(), move |_| {
        counter.fetch_add(1, Ordering::SeqCst);
    })
    .unwrap();
    // Give the watches a moment to start.
    std::thread::sleep(Duration::from_millis(200));

    // Build output: nothing to report.
    std::fs::write(repo.path().join("Saved/cache.bin"), "x").unwrap();
    std::thread::sleep(Duration::from_millis(900));
    assert_eq!(
        changes.load(Ordering::SeqCst),
        0,
        "an ignored file was reported"
    );

    // An edit: reported once, however many writes it took.
    for n in 0..5 {
        std::fs::write(repo.path().join("notes.txt"), format!("edit {n}")).unwrap();
    }
    assert!(reaches(&changes, 1), "the edit wasn't reported");
    std::thread::sleep(Duration::from_millis(600));
    // Once, gathered; twice at most if a slow machine stalls between the writes for longer
    // than the quiet time (as build servers do).
    let reports = changes.load(Ordering::SeqCst);
    assert!(
        reports <= 2,
        "one burst, reported {reports} times: the writes weren't gathered"
    );

    // A file in a folder made after watching started.
    std::fs::create_dir_all(repo.path().join("src/levels")).unwrap();
    std::thread::sleep(Duration::from_millis(600));
    let before = changes.load(Ordering::SeqCst);
    std::fs::write(repo.path().join("src/levels/one.txt"), "x").unwrap();
    assert!(
        reaches(&changes, before + 1),
        "a change in a new folder wasn't reported"
    );

    stop(&state);
    std::thread::sleep(Duration::from_millis(100));
    let after = changes.load(Ordering::SeqCst);
    std::fs::write(repo.path().join("notes.txt"), "after stopping").unwrap();
    std::thread::sleep(Duration::from_millis(900));
    assert_eq!(
        changes.load(Ordering::SeqCst),
        after,
        "reported after stopping"
    );
}

/// A repository being watched, and the bursts of changes reported.
struct Watched {
    repo: TempRepo,
    bursts: Arc<Mutex<Vec<Burst>>>,
    _state: Watching,
}

impl Watched {
    /// With a file per name, all committed.
    fn new(name: &str, files: &[&str]) -> Self {
        let repo = TempRepo::new(name);
        with_identity(&repo);
        for file in files {
            std::fs::write(repo.path().join(file), "one\ntwo\nthree\n").unwrap();
        }
        repo.git(&["add", "."]);
        repo.git(&["commit", "-qm", "the files"]);
        let state = Watching::default();
        let bursts = Arc::new(Mutex::new(Vec::new()));
        let seen = bursts.clone();
        watch(&state, repo.path(), move |burst| {
            seen.lock().unwrap().push(burst);
        })
        .unwrap();
        let watched = Self {
            repo,
            bursts,
            _state: state,
        };
        // What making it changed can still be on its way (on macOS).
        watched.reported();
        watched
    }

    fn write(&self, file: &str, text: &str) {
        std::fs::write(self.repo.path().join(file), text).unwrap();
    }

    /// What's reported within a second and a half, as one burst.
    fn reported(&self) -> Burst {
        std::thread::sleep(Duration::from_millis(1500));
        let bursts = std::mem::take(&mut *self.bursts.lock().unwrap());
        bursts.iter().fold(Burst::default(), |all, burst| Burst {
            files: all.files.max(burst.files),
            history: all.history.max(burst.history),
        })
    }

    /// Run `action`, and say when what it changed could be read, once the system has had a
    /// moment to report it.
    fn run(&self, action: Action) -> SystemTime {
        outcome(&self.repo, action);
        std::thread::sleep(Duration::from_millis(250));
        SystemTime::now()
    }
}

/// Stage, unstage or throw away a line added to `a.txt`.
fn line(mode: LineMode, line: u32) -> Action {
    Action::ApplyLines {
        file: "a.txt".into(),
        mode,
        added: vec![line],
        removed: vec![],
    }
}

#[test]
fn staging_changes_only_the_files_before_theyre_read_again() {
    let watched = Watched::new("watch-staging", &["a.txt"]);
    watched.write("a.txt", "one\ntwo\nthree\nfour\nfive\n");
    assert!(
        watched.reported().files.is_some(),
        "the edits weren't reported"
    );

    for action in [
        line(LineMode::Stage, 4),
        line(LineMode::Discard, 5),
        Action::Unstage {
            paths: vec!["a.txt".into()],
        },
    ] {
        let said = format!("{action:?}");
        let read = watched.run(action);
        repo::uncommitted_changes(watched.repo.path()).unwrap();
        let burst = watched.reported();
        assert!(burst.files.is_some_and(|at| at < read), "{said}: {burst:?}");
        assert_eq!(burst.history, None, "{said} changed the history");
    }
}

#[test]
fn a_commit_changes_the_history_before_its_read_again() {
    let watched = Watched::new("watch-commit", &["a.txt"]);
    watched.write("a.txt", "changed\n");
    watched.repo.git(&["add", "a.txt"]);
    watched.reported();
    let read = watched.run(Action::Commit {
        message: "a change".into(),
        amend: false,
        no_verify: false,
    });
    repo::load_with(watched.repo.path(), options(10)).unwrap();
    let burst = watched.reported();
    assert!(burst.history.is_some_and(|at| at < read), "{burst:?}");
    assert!(burst.files.is_none_or(|at| at < read), "{burst:?}");
}

#[test]
fn changes_made_after_reading_are_later_than_it() {
    let watched = Watched::new("watch-outside", &["a.txt", "b.txt"]);
    watched.write("a.txt", "changed\n");
    let paths = vec!["a.txt".to_owned()];
    let read = watched.run(Action::Stage { paths });
    repo::uncommitted_changes(watched.repo.path()).unwrap();
    // In the same burst as Tributary's own.
    watched.write("b.txt", "saved in an editor\n");
    let burst = watched.reported();
    assert!(burst.files.is_some_and(|at| at > read), "{burst:?}");
    assert_eq!(burst.history, None);

    // Staged on the command line, and a branch made there.
    let read = SystemTime::now();
    watched.repo.git(&["add", "b.txt"]);
    watched.repo.git(&["branch", "other"]);
    let burst = watched.reported();
    assert!(burst.files.is_some_and(|at| at > read), "{burst:?}");
    assert!(burst.history.is_some_and(|at| at > read), "{burst:?}");
}

#[test]
fn refreshing_the_index_in_the_background_isnt_reported() {
    let watched = Watched::new("watch-refreshed", &["a.txt", "b.txt", "c.txt"]);
    // Written again as they were: they have to be read to tell, and the index is refreshed.
    for file in ["a.txt", "b.txt"] {
        watched.write(file, "one\ntwo\nthree\n");
    }
    watched.reported();
    let index = watched.repo.path().join(".git/index");
    let written = || index.metadata().unwrap().modified().unwrap();
    let before = written();
    repo::uncommitted_changes(watched.repo.path()).unwrap();
    // A moment later: see `repo::status::refresh`.
    let asked = Instant::now();
    while written() == before && asked.elapsed() < Duration::from_secs(15) {
        std::thread::sleep(Duration::from_millis(25));
    }
    assert!(written() > before, "the index wasn't refreshed");
    assert_eq!(watched.reported(), Burst::default());
}
