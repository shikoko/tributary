//! The fetches, pulls, pushes and clones under way, so they can be cancelled.

use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdout, Command, ExitStatus};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use crate::error::Result;

/// One that is under way: from when it was asked for, so also while it waits for its turn
/// (see `turns`).
struct Entry {
    id: u64,
    /// The folder it runs in (a repository, or one of its submodules).
    workdir: PathBuf,
    /// Its git, once that runs.
    child: Mutex<Option<Child>>,
    cancelled: AtomicBool,
}

impl Entry {
    fn child(&self) -> MutexGuard<'_, Option<Child>> {
        self.child.lock().unwrap_or_else(|e| e.into_inner())
    }
}

static RUNNING: Mutex<Vec<Arc<Entry>>> = Mutex::new(Vec::new());
static NEXT_ID: AtomicU64 = AtomicU64::new(0);

fn entries() -> MutexGuard<'static, Vec<Arc<Entry>>> {
    RUNNING.lock().unwrap_or_else(|e| e.into_inner())
}

/// Stop the fetches, pulls and pushes running (or waiting to) in the repository at `path`
/// (and its submodules), or every one without a path. Returns false if there are none.
pub fn cancel(path: Option<&Path>) -> bool {
    let path = path.map(canonical);
    let mut stopped = false;
    for run in entries().iter() {
        if path
            .as_ref()
            .is_some_and(|path| !run.workdir.starts_with(path))
        {
            continue;
        }
        // Before looking for its git: one about to start sees this and doesn't.
        run.cancelled.store(true, Ordering::SeqCst);
        if let Some(child) = run.child().as_mut() {
            let _ = child.kill();
        }
        stopped = true;
    }
    stopped
}

/// `path` as the file system has it, to compare: the same however it was written.
fn canonical(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// A command [`cancel`] can stop, until this is dropped.
pub(super) struct Running(Arc<Entry>);

impl Running {
    pub(super) fn start(workdir: &Path) -> Self {
        let entry = Arc::new(Entry {
            id: NEXT_ID.fetch_add(1, Ordering::SeqCst),
            workdir: canonical(workdir),
            child: Mutex::new(None),
            cancelled: AtomicBool::new(false),
        });
        entries().push(entry.clone());
        Running(entry)
    }

    /// A number of its own.
    pub(super) fn id(&self) -> u64 {
        self.0.id
    }

    pub(super) fn cancelled(&self) -> bool {
        self.0.cancelled.load(Ordering::SeqCst)
    }

    /// Start `git`, whose output is piped, returning that. None when it was cancelled
    /// already, and git doesn't run.
    pub(super) fn spawn(&self, git: &mut Command) -> Result<Option<(ChildStdout, ChildStderr)>> {
        let mut slot = self.0.child();
        if self.cancelled() {
            return Ok(None);
        }
        let mut child = git.spawn().map_err(|e| format!("Could not run git: {e}"))?;
        let output = child.stdout.take().zip(child.stderr.take());
        *slot = Some(child);
        Ok(Some(output.ok_or("Could not read git's output")?))
    }

    /// How its git ended, if it has.
    pub(super) fn exited(&self) -> Result<Option<ExitStatus>> {
        match self.0.child().as_mut() {
            Some(child) => Ok(child
                .try_wait()
                .map_err(|e| format!("Could not run git: {e}"))?),
            None => Ok(None),
        }
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        entries().retain(|run| run.id != self.0.id);
    }
}

#[cfg(test)]
mod tests;
