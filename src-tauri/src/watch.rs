//! Noticing changes made outside the app (an editor saving a file, a commit from the
//! command line, a pull by an agent), so the open repository shows them at once instead
//! of the next time the window gets the focus.
//!
//! One repository is watched at a time: the open tab's. Changes come in bursts (a build,
//! a checkout), so they're gathered for a moment and reported once. Files git ignores
//! (build output, caches) don't count, and on Linux their folders aren't even watched:
//! inotify needs one watch per folder, and big projects have a lot of them.
//!
//! What Tributary itself does changes the same files. A report says when they last changed,
//! so the interface can tell that it has read them since, and needn't again
//! (`src/app/useOutsideChanges.ts`).

use std::path::{Path, PathBuf};
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, SystemTime};

use ignore::gitignore::{Gitignore, GitignoreBuilder};
use notify::event::ModifyKind;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use ts_rs::TS;

/// How long changes have to stop before they're reported.
const QUIET: Duration = Duration::from_millis(400);
/// On Linux, folders watched at most; a bigger tree falls back to refreshing on focus.
const MAX_FOLDERS: usize = 20_000;

/// The watcher for the repository being watched, if any.
#[derive(Default)]
pub struct Watching(Mutex<Option<(PathBuf, Arc<Mutex<RecommendedWatcher>>)>>);

/// The open repository changed: what did, and when each last did (milliseconds since 1970).
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RepoChanged {
    pub path: String,
    /// Its files, or what's staged of them: the uncommitted changes.
    pub files: Option<i64>,
    /// Anything else about it: its commits, branches, settings, a merge under way.
    pub history: Option<i64>,
}

/// A burst of changes: when the files (or what's staged of them) last changed in it, and when
/// the rest of the repository did.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Burst {
    pub files: Option<SystemTime>,
    pub history: Option<SystemTime>,
}

impl Burst {
    /// For the interface, about the repository opened as `path`.
    pub fn of(self, path: String) -> RepoChanged {
        let milliseconds = |at: SystemTime| {
            at.duration_since(SystemTime::UNIX_EPOCH)
                .map_or(0, |since| since.as_millis() as i64)
        };
        RepoChanged {
            path,
            files: self.files.map(milliseconds),
            history: self.history.map(milliseconds),
        }
    }
}

/// What a change is to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Part {
    /// What's staged: `.git/index`.
    Index,
    /// A file in the working tree.
    File,
    /// The rest of `.git`.
    History,
}

/// What a change at `path` (absolute, inside `workdir`) is to, or None when it can't change
/// what the app shows.
fn part(path: &Path, workdir: &Path, ignored: &Gitignore) -> Option<Part> {
    let relative = path.strip_prefix(workdir).ok()?;
    let mut parts = relative.components();
    if parts
        .next()
        .is_some_and(|first| first.as_os_str() == ".git")
    {
        // Inside .git: the index, HEAD, refs and the merge or rebase state matter; objects
        // (written by every commit and fetch, which change refs too), logs and lock files
        // don't, nor do Tributary's own refs (what Undo and local history go back to), which
        // are read when they're asked for, nor the index git makes for a stash.
        let rest: Vec<String> = parts
            .map(|part| part.as_os_str().to_string_lossy().into_owned())
            .collect();
        let rest: Vec<&str> = rest.iter().map(String::as_str).collect();
        return match rest.as_slice() {
            [] | ["objects" | "logs" | "lfs", ..] | ["refs", "tributary", ..] => None,
            [.., name] if name.ends_with(".lock") => None,
            [name] if name.starts_with("index.stash.") => None,
            ["index"] => Some(Part::Index),
            _ => Some(Part::History),
        };
    }
    (!ignored
        .matched_path_or_any_parents(relative, path.is_dir())
        .is_ignore())
    .then_some(Part::File)
}

/// What's changed so far in a burst.
#[derive(Default)]
struct Gathered {
    burst: Burst,
    /// Each time the index changed, and when the index there was then had been written.
    index: Vec<(SystemTime, Option<SystemTime>)>,
}

impl Gathered {
    /// `event`, which came at `at`, in the working tree at `root`.
    fn add(&mut self, event: &Event, at: SystemTime, root: &Path, ignored: &Gitignore) {
        if is_access(event) {
            return;
        }
        for path in &event.paths {
            if says_nothing_new(event, path) {
                continue;
            }
            match part(path, root, ignored) {
                Some(Part::Index) => {
                    let written = path.metadata().and_then(|index| index.modified()).ok();
                    self.index.push((at, written));
                }
                Some(Part::File) => self.burst.files = self.burst.files.max(Some(at)),
                Some(Part::History) => self.burst.history = self.burst.history.max(Some(at)),
                None => {}
            }
        }
    }

    /// The whole burst, once it's over. The index Tributary refreshed in the background
    /// (written at `refreshed`) isn't a change: it has new timestamps, and says the same.
    fn over(self, refreshed: Option<SystemTime>) -> Burst {
        let index = self
            .index
            .into_iter()
            .filter(|(_, written)| written.is_none() || *written != refreshed)
            .map(|(at, _)| at)
            .max();
        Burst {
            files: self.burst.files.max(index),
            ..self.burst
        }
    }
}

/// What .gitignore (at the top) and .git/info/exclude ignore.
fn ignore_rules(workdir: &Path) -> Gitignore {
    let mut builder = GitignoreBuilder::new(workdir);
    builder.add(workdir.join(".gitignore"));
    builder.add(workdir.join(".git").join("info").join("exclude"));
    builder.build().unwrap_or_else(|_| Gitignore::empty())
}

/// Watch the repository at `workdir`, calling `changed` (on another thread) after each
/// burst of changes, with when they were. Replaces what was watched before.
pub fn watch(
    state: &Watching,
    workdir: &Path,
    changed: impl Fn(Burst) + Send + 'static,
) -> Result<(), String> {
    let workdir = workdir
        .canonicalize()
        .map_err(|e| format!("Can't watch {}: {e}", workdir.display()))?;
    let mut current = state
        .0
        .lock()
        .map_err(|_| "The watcher is stuck.".to_owned())?;
    if current
        .as_ref()
        .is_some_and(|(watched, _)| *watched == workdir)
    {
        return Ok(());
    }
    // Stop watching the last one first.
    *current = None;

    let ignored = Arc::new(ignore_rules(&workdir));
    let (send, receive) = channel::<(SystemTime, Event)>();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
        if let Ok(event) = event {
            let _ = send.send((SystemTime::now(), event));
        }
    })
    .map_err(|e| format!("Can't watch for changes: {e}"))?;

    if cfg!(target_os = "linux") {
        // One watch per folder that isn't ignored (and .git's own, which matter).
        let mut folders = Vec::new();
        for entry in ignore::WalkBuilder::new(&workdir)
            .hidden(false)
            .filter_entry(|entry| entry.file_name() != ".git")
            .build()
            .flatten()
        {
            if entry.file_type().is_some_and(|kind| kind.is_dir()) {
                folders.push(entry.into_path());
                if folders.len() > MAX_FOLDERS {
                    return Err(
                        "Too many folders to watch: changes show when you come back to the window."
                            .into(),
                    );
                }
            }
        }
        for folder in &folders {
            let _ = watcher.watch(folder, RecursiveMode::NonRecursive);
        }
        let git_dir = workdir.join(".git");
        if git_dir.is_dir() {
            let _ = watcher.watch(&git_dir, RecursiveMode::NonRecursive);
            let _ = watcher.watch(&git_dir.join("refs"), RecursiveMode::Recursive);
        }
    } else {
        watcher
            .watch(&workdir, RecursiveMode::Recursive)
            .map_err(|e| format!("Can't watch for changes: {e}"))?;
    }

    // Gather a burst of changes, then report it once. The thread holds the watcher weakly,
    // so it stops when the watcher is replaced or dropped.
    let root = workdir.clone();
    let watcher = Arc::new(Mutex::new(watcher));
    let weak: Weak<Mutex<RecommendedWatcher>> = Arc::downgrade(&watcher);
    std::thread::spawn(move || {
        loop {
            let Ok((at, first)) = receive.recv() else {
                // The watcher was dropped: stop.
                return;
            };
            if weak.strong_count() == 0 {
                return;
            }
            let mut gathered = Gathered::default();
            watch_new_folders(&weak, &first, &root, &ignored);
            gathered.add(&first, at, &root, &ignored);
            loop {
                match receive.recv_timeout(QUIET) {
                    Ok((at, event)) => {
                        watch_new_folders(&weak, &event, &root, &ignored);
                        gathered.add(&event, at, &root, &ignored);
                    }
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            let burst = gathered.over(crate::git::refreshed_index(&root));
            if burst != Burst::default() {
                changed(burst);
            }
        }
    });
    *current = Some((workdir, watcher));
    Ok(())
}

/// On Linux, a folder created after watching started gets a watch of its own.
fn watch_new_folders(
    watcher: &Weak<Mutex<RecommendedWatcher>>,
    event: &Event,
    root: &Path,
    ignored: &Gitignore,
) {
    if !cfg!(target_os = "linux") || !matches!(event.kind, EventKind::Create(_)) {
        return;
    }
    let Some(watcher) = watcher.upgrade() else {
        return;
    };
    for path in &event.paths {
        if !path.is_dir()
            || part(path, root, ignored).is_none()
            || path.starts_with(root.join(".git"))
        {
            continue;
        }
        let Ok(mut watcher) = watcher.lock() else {
            return;
        };
        // Folders made inside it at the same time (like `mkdir -p`) send no events of their own.
        for entry in ignore::WalkBuilder::new(path)
            .hidden(false)
            .build()
            .flatten()
        {
            if entry.file_type().is_some_and(|kind| kind.is_dir()) {
                let _ = watcher.watch(entry.path(), RecursiveMode::NonRecursive);
            }
        }
    }
}

/// Reading a file isn't a change.
fn is_access(event: &Event) -> bool {
    matches!(event.kind, EventKind::Access(_))
}

/// A folder that's there and was "modified" (as Windows says of one when a file in it
/// changes) says nothing: what changed in it has an event of its own. One that was renamed does.
fn says_nothing_new(event: &Event, path: &Path) -> bool {
    matches!(event.kind, EventKind::Modify(kind) if !matches!(kind, ModifyKind::Name(_)))
        && path.is_dir()
}

/// Stop watching.
pub fn stop(state: &Watching) {
    if let Ok(mut current) = state.0.lock() {
        *current = None;
    }
}

#[cfg(test)]
mod tests;
