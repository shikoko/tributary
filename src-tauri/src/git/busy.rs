//! Waiting for a background refresh of a working tree's index, and counting the git
//! commands running.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime};

use super::Git;

/// The working trees whose index is being refreshed in the background (see
/// `repo::status`), and a way to wait until that's done.
static REFRESHING: LazyLock<(Mutex<HashSet<PathBuf>>, Condvar)> = LazyLock::new(Default::default);

/// The working trees whose index was refreshed in the background, and when the index the
/// refresh left there was written.
static REFRESHED: LazyLock<Mutex<HashMap<PathBuf, SystemTime>>> = LazyLock::new(Default::default);

/// The same folder however it's written (a symlinked temporary folder, say).
fn same_folder(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_owned())
}

/// While this lives, a working tree's index is being refreshed in the background.
pub(crate) struct RefreshingIndex(PathBuf);

/// Mark `workdir`'s index as being refreshed in the background, so the git commands
/// someone asked for there wait for it instead of failing on the index's lock. None when
/// a refresh is under way there already.
pub(crate) fn refreshing_index(workdir: &Path) -> Option<RefreshingIndex> {
    let folder = same_folder(workdir);
    let inserted = REFRESHING
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(folder.clone());
    // Made only when it's this refresh's to end: one made and dropped here would end the
    // refresh under way (and, while the lock is held, never get it).
    inserted.then(|| RefreshingIndex(folder))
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
        let (refreshing, done) = &*REFRESHING;
        refreshing
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.0);
        done.notify_all();
    }
}

impl Git {
    /// Before a command someone asked for: wait (ten seconds at most) for a background
    /// refresh of this working tree's index, which holds the index's lock while it writes.
    pub(crate) fn wait_for_index(&self) {
        if self.background {
            return;
        }
        let (refreshing, done) = &*REFRESHING;
        let mut refreshing = refreshing.lock().unwrap_or_else(|e| e.into_inner());
        if refreshing.is_empty() {
            return;
        }
        let folder = same_folder(&self.workdir);
        let until = Instant::now() + Duration::from_secs(10);
        while refreshing.contains(&folder) {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return;
            }
            refreshing = done
                .wait_timeout(refreshing, left)
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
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
