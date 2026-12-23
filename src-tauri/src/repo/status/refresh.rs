//! Keeping the index's timestamps up to date, so that a status is quick.
//!
//! Files whose timestamps changed but whose content didn't (after a tool touched them, or a
//! copy) have to be read again on every status, which takes seconds for big assets. `git
//! status` stores their new timestamps in the index, like it does on the command line, so
//! that only happens once.
//!
//! It holds the index's lock while it runs, and a git command that needs the lock then fails
//! ("Unable to create index.lock: File exists"). So it never runs beside one:
//!
//! - Tributary's own commands wait for it, and it doesn't start while one runs
//!   ([`crate::git::refreshing_index`]).
//! - Git run by anything else (a terminal, a script, an editor) can't be waited for, but
//!   comes in bursts, like the commits of a rebase: it waits until the index has been left
//!   alone for a moment ([`LEFT_ALONE`]).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime};

use crate::git::Git;

/// How long after the last status, with the index as that status read it, it's refreshed.
const LEFT_ALONE: Duration = Duration::from_secs(2);

/// A refresh that's to come.
struct Planned {
    due: Instant,
    /// When the index the status was made from was written. None: it isn't known, and
    /// doesn't matter to anyone.
    read: Option<SystemTime>,
    /// When the index there was then had been written.
    found: Option<SystemTime>,
}

/// The refreshes to come, by the index's path: a thread waits for each.
static PLANNED: LazyLock<Mutex<HashMap<PathBuf, Planned>>> = LazyLock::new(Mutex::default);

/// Refresh the index of `repo` in the background, once it has been left alone for a moment.
/// Another status before then puts it off. If the index was changed since, or git is busy
/// there, it isn't refreshed: the next status asks for it again.
///
/// `read`: when the index the status was made from was written. If it's still that one, the
/// refresh brings nothing new, and whoever watches the repository is told so
/// ([`crate::watch`]), or the whole repository would be loaded again for it.
pub(super) fn refresh_index(repo: &gix::Repository, read: Option<SystemTime>) {
    let Some(workdir) = repo.workdir().map(Path::to_owned) else {
        return;
    };
    let index = repo.index_path();
    let planned = Planned {
        due: Instant::now() + LEFT_ALONE,
        read,
        found: read.or_else(|| written(&index)),
    };
    let waited_for = PLANNED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(index.clone(), planned)
        .is_some();
    if !waited_for {
        std::thread::spawn(move || {
            let planned = once_due(&index);
            if planned.found.is_some() && written(&index) == planned.found {
                refresh(workdir, &index, planned.read);
            }
        });
    }
}

/// Wait until the refresh planned for `index` is due, however often it's put off meanwhile.
fn once_due(index: &Path) -> Planned {
    loop {
        let left = {
            let mut planned = PLANNED.lock().unwrap_or_else(|e| e.into_inner());
            let left = planned[index].due.saturating_duration_since(Instant::now());
            if left.is_zero()
                && let Some(due) = planned.remove(index)
            {
                return due;
            }
            left
        };
        std::thread::sleep(left);
    }
}

fn refresh(workdir: PathBuf, index: &Path, read: Option<SystemTime>) {
    let Some(refreshing) = crate::git::refreshing_index(&workdir) else {
        return;
    };
    if let Ok(git) = Git::find(workdir).map(|git| git.in_background()) {
        let as_read = read.is_some() && written(index) == read;
        let _ = git.run_with_env(
            &[
                "status",
                "--porcelain",
                "--untracked-files=no",
                "--ignore-submodules",
            ],
            // It only writes the index when it may lock it, which work in the background
            // otherwise doesn't.
            &[("GIT_OPTIONAL_LOCKS", "1")],
        );
        if as_read
            && let Some(now) = written(index)
            && Some(now) != read
        {
            refreshing.wrote(now);
        }
    }
}

/// When the file at `path` was last written.
pub(super) fn written(path: &Path) -> Option<SystemTime> {
    path.metadata().and_then(|file| file.modified()).ok()
}
