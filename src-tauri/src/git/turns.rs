//! Fetches and pulls in one repository, one at a time.
//!
//! Two at once clash. Each notes where the remote branches are when it starts, and git
//! refuses to move one that has moved since ("cannot lock ref … is at … but expected …"), so
//! the slower of the two fails although nothing is wrong. A pull also reads what its fetch
//! left in `FETCH_HEAD`, which any other fetch writes over.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Condvar, LazyLock, Mutex};
use std::time::{Duration, Instant};

use super::Git;
use super::askpass::command_name;
use crate::error::{Error, Result};

/// The repositories being fetched in, and a way to wait until one isn't. By the git
/// directory their working trees share, as those share their remote branches.
static FETCHING: LazyLock<(Mutex<HashSet<PathBuf>>, Condvar)> = LazyLock::new(Default::default);

/// How long to wait for another fetch: one that hangs (a server that stopped answering)
/// doesn't hold up the others for good.
const LONGEST_WAIT: Duration = Duration::from_secs(30);

/// How often one that waits looks whether it was cancelled.
const LOOK_AGAIN: Duration = Duration::from_millis(50);

/// How long another program gets to finish its fetch before one it overtook runs again.
const PAUSE: Duration = Duration::from_millis(300);

/// While this lives, a fetch or a pull has its turn in a repository.
pub(super) struct Turn(PathBuf);

impl Drop for Turn {
    fn drop(&mut self) {
        let (fetching, ended) = &*FETCHING;
        fetching
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.0);
        ended.notify_all();
    }
}

/// Whether git's `args` fetch: the commands that take turns.
fn fetches(args: &[&str]) -> bool {
    matches!(command_name(args).as_str(), "fetch" | "pull")
}

impl Git {
    /// Before a fetch or a pull: wait for the one under way in this repository, if any, and
    /// take the turn. None, to go ahead all the same, for another command, once `cancelled`
    /// says so, and when the one under way takes too long.
    pub(super) fn take_turn(&self, args: &[&str], cancelled: &dyn Fn() -> bool) -> Option<Turn> {
        if !fetches(args) {
            return None;
        }
        self.take_turn_within(LONGEST_WAIT, cancelled)
    }

    fn take_turn_within(&self, longest: Duration, cancelled: &dyn Fn() -> bool) -> Option<Turn> {
        let repo = crate::repo::discover(&self.workdir).ok()?;
        let shared = repo.common_dir();
        let shared = shared.canonicalize().unwrap_or_else(|_| shared.to_owned());
        let until = Instant::now() + longest;
        let (fetching, ended) = &*FETCHING;
        let mut fetching = fetching.lock().unwrap_or_else(|e| e.into_inner());
        while fetching.contains(&shared) {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() || cancelled() {
                return None;
            }
            fetching = ended
                .wait_timeout(fetching, left.min(LOOK_AGAIN))
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
        fetching.insert(shared.clone());
        Some(Turn(shared))
    }
}

/// Run git's `args` with `run`, and once more if it was a fetch or a pull that another
/// program's fetch overtook: Tributary's own take turns, but an editor or a terminal can fetch
/// at any time. The second one starts from where the other left the remote branches.
pub(super) fn again_if_overtaken<T>(
    args: &[&str],
    mut run: impl FnMut() -> Result<T>,
) -> Result<T> {
    match run() {
        Err(Error::Git(message)) if fetches(args) && overtaken(&message) => {
            std::thread::sleep(PAUSE);
            run()
        }
        result => result,
    }
}

/// Whether git's `message` says that a remote branch was moved, or was being moved, by
/// something else. Only a fetch moves those (a pull has merged nothing yet when its fetch
/// fails), so running it again is safe. Newer versions of git can say it in the second way.
fn overtaken(message: &str) -> bool {
    const MOVED: [&str; 5] = [
        "but expected",
        "reference already exists",
        "File exists",
        "incorrect old value provided",
        "reference does not exist",
    ];
    message.lines().any(|line| {
        line.strip_prefix("error: ").is_some_and(|said| {
            (said.starts_with("cannot lock ref 'refs/remotes/")
                || said.starts_with("fetching ref refs/remotes/"))
                && MOVED.iter().any(|moved| said.contains(moved))
        })
    })
}

#[cfg(test)]
mod tests;
