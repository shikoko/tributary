//! Keeping a background refresh of a working tree's index and the commands run there apart,
//! and counting the git commands running.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use super::Git;

/// The working trees whose index is in use: never by a refresh and by commands at once.
#[derive(Default)]
struct Indexes {
    /// Being refreshed in the background (see `repo::status`).
    refreshing: HashSet<PathBuf>,
    /// Where commands someone asked for are running, and how many.
    commands: HashMap<PathBuf, usize>,
}

/// The indexes in use, and a way to wait until a refresh is done.
static INDEXES: LazyLock<(Mutex<Indexes>, Condvar)> = LazyLock::new(Default::default);

fn indexes() -> MutexGuard<'static, Indexes> {
    INDEXES.0.lock().unwrap_or_else(|e| e.into_inner())
}

/// The working trees whose index was refreshed in the background, and when the index the
/// refresh left there was written.
static REFRESHED: LazyLock<Mutex<HashMap<PathBuf, SystemTime>>> = LazyLock::new(Default::default);

/// The same folder however it's written (a symlinked temporary folder, say).
fn same_folder(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_owned())
}

/// While this lives, a working tree's index is being refreshed in the background.
pub(crate) struct RefreshingIndex(PathBuf);

/// Mark `workdir`'s index as being refreshed in the background, so the commands someone
/// asked for there wait for it instead of failing on the index's lock. None when one is
/// running there, which would fail on it too (a rebase takes the lock for each commit), or
/// a refresh is under way already.
pub(crate) fn refreshing_index(workdir: &Path) -> Option<RefreshingIndex> {
    let folder = same_folder(workdir);
    let started = {
        let mut indexes = indexes();
        !indexes.commands.contains_key(&folder) && indexes.refreshing.insert(folder.clone())
    };
    // Made only when it's this refresh's to end: one made and dropped here would end the
    // refresh under way (and, while the lock is held, never get it).
    started.then(|| RefreshingIndex(folder))
}

impl RefreshingIndex {
    /// The refresh wrote the index (at `written`), and nothing in it is new: it had been read
    /// as it was just before.
    pub(crate) fn wrote(&self, written: SystemTime) {
        REFRESHED
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(self.0.clone(), written);
    }
}

/// When the last background refresh of `workdir`'s index that brought nothing new wrote it:
/// an index written then says what was read before it.
pub(crate) fn refreshed_index(workdir: &Path) -> Option<SystemTime> {
    REFRESHED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&same_folder(workdir))
        .copied()
}

impl Drop for RefreshingIndex {
    fn drop(&mut self) {
        indexes().refreshing.remove(&self.0);
        INDEXES.1.notify_all();
    }
}

/// While this lives, a command someone asked for is running in a working tree, and its index
/// isn't refreshed.
pub(crate) struct UsingIndex(PathBuf);

/// Before a command someone asked for in `workdir`: wait (ten seconds at most) for a
/// background refresh of its index, which holds the index's lock while it runs, and keep
/// another from starting until the command is done.
pub(crate) fn use_index(workdir: &Path) -> UsingIndex {
    let folder = same_folder(workdir);
    let until = Instant::now() + Duration::from_secs(10);
    let mut indexes = indexes();
    while indexes.refreshing.contains(&folder) {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        indexes = INDEXES
            .1
            .wait_timeout(indexes, left)
            .unwrap_or_else(|e| e.into_inner())
            .0;
    }
    *indexes.commands.entry(folder.clone()).or_default() += 1;
    UsingIndex(folder)
}

impl Drop for UsingIndex {
    fn drop(&mut self) {
        let mut indexes = indexes();
        if let Some(running) = indexes.commands.get_mut(&self.0) {
            *running -= 1;
            if *running == 0 {
                indexes.commands.remove(&self.0);
            }
        }
    }
}

impl Git {
    /// [`use_index`], for a command that isn't background work: that never takes the index's
    /// lock, except to refresh it.
    pub(super) fn use_index(&self) -> Option<UsingIndex> {
        (!self.background).then(|| use_index(&self.workdir))
    }
}

/// How many git commands are running, so an update can wait until none are.
static WORKING: AtomicUsize = AtomicUsize::new(0);

/// Counts a git command as running until it's dropped.
pub(crate) struct Working;

impl Working {
    pub(crate) fn start() -> Working {
        WORKING.fetch_add(1, Ordering::SeqCst);
        Working
    }
}

impl Drop for Working {
    fn drop(&mut self) {
        WORKING.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Whether any git command is running, in any repository.
pub fn working() -> bool {
    WORKING.load(Ordering::SeqCst) > 0
}
