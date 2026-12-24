//! The uncommitted changes as `git status` lists them, for a repository inside WSL.
//!
//! From Windows, each file there is reached through a network share, and has other
//! timestamps and ids than the ones git in the distribution wrote in the index: gix would
//! read every file again, each time. The distribution's git, started once, has them at hand.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use gix::bstr::ByteSlice;

use super::{FileChange, FileStatus, Listed, refresh_index};
use crate::git::Git;

/// A status that took longer than this may have read files again only because their
/// timestamps changed: the index is refreshed after it, so that happens once.
const SLOW: Duration = Duration::from_secs(1);
/// But not more often than this: a big working tree always takes long.
const REFRESH_EVERY: Duration = Duration::from_secs(10 * 60);

/// The changes in `repo`'s working tree, listed by `git`. None if it couldn't.
pub(super) fn changes(repo: &gix::Repository, git: &Git) -> Option<Listed> {
    let started = Instant::now();
    let printed = git
        .run_with_env(
            &[
                "status",
                "--porcelain=v1",
                "-z",
                "--untracked-files=normal",
                "--ignore-submodules=dirty",
            ],
            // Without taking the index's lock, which a git someone runs meanwhile may want.
            &[("GIT_OPTIONAL_LOCKS", "0")],
        )
        .ok()?;
    if started.elapsed() > SLOW && due_for_refresh(git) {
        // Nothing in WSL is watched, so when it was written doesn't matter.
        refresh_index(repo, None);
    }
    let mut listed = parse(&printed);
    // Submodules at another commit than the staged one are compared on their own, as for
    // any repository.
    if let Ok(index) = repo.index_or_empty() {
        listed.status.unstaged.retain(|change| {
            change.status != FileStatus::Modified
                || index
                    .entry_by_path(change.path.as_bytes().as_bstr())
                    .is_none_or(|entry| entry.mode != gix::index::entry::Mode::COMMIT)
        });
    }
    // Of the new folders, the ones that are repositories of their own stay whole.
    listed.repositories = listed
        .status
        .unstaged
        .iter()
        .filter(|change| change.status == FileStatus::Untracked && change.path.ends_with('/'))
        .filter(|change| git.workdir().join(&change.path).join(".git").exists())
        .map(|change| change.path.clone())
        .collect();
    Some(listed)
}

/// Whether the index of `git`'s working tree wasn't refreshed for this lately.
fn due_for_refresh(git: &Git) -> bool {
    static REFRESHED: LazyLock<Mutex<HashMap<PathBuf, Instant>>> = LazyLock::new(Default::default);
    let mut refreshed = REFRESHED.lock().unwrap_or_else(|e| e.into_inner());
    let due = refreshed
        .get(git.workdir())
        .is_none_or(|at| at.elapsed() > REFRESH_EVERY);
    if due {
        refreshed.insert(git.workdir().to_owned(), Instant::now());
    }
    due
}

/// What `git status --porcelain=v1 -z` printed: for each file, a letter for what's staged,
/// one for what isn't, and its path; then, for a rename or a copy, the path before it.
/// Files with conflicts are left out: they're taken from the index.
fn parse(printed: &str) -> Listed {
    let mut listed = Listed::default();
    let mut parts = printed.split('\0');
    while let Some(entry) = parts.next() {
        let (Some(codes), Some(path)) = (entry.get(..2), entry.get(3..)) else {
            continue;
        };
        let mut letters = codes.chars();
        let (staged, unstaged) = (letters.next(), letters.next());
        let old_path = codes
            .contains(['R', 'C'])
            .then(|| parts.next().map(str::to_owned))
            .flatten();
        if codes.contains('U') || matches!(codes, "AA" | "DD") {
            continue;
        }
        if codes == "??" {
            listed.status.unstaged.push(FileChange {
                path: path.to_owned(),
                old_path: None,
                status: FileStatus::Untracked,
            });
            continue;
        }
        let change = |letter: Option<char>| {
            let status = match letter? {
                'M' | 'T' => FileStatus::Modified,
                'A' => FileStatus::Added,
                'D' => FileStatus::Deleted,
                'R' => FileStatus::Renamed,
                'C' => FileStatus::Copied,
                _ => return None,
            };
            let moved = matches!(status, FileStatus::Renamed | FileStatus::Copied);
            Some(FileChange {
                path: path.to_owned(),
                old_path: old_path.clone().filter(|_| moved),
                status,
            })
        };
        listed.status.staged.extend(change(staged));
        listed.status.unstaged.extend(change(unstaged));
    }
    listed
}

#[cfg(test)]
mod tests;
