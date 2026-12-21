//! A remote's branches as remembered here from its last fetch (`refs/remotes/<remote>/…`):
//! which of them the remote really has now, keeping the work in those it no longer has when
//! that work isn't anywhere else here, and moving a remote to a new address without losing
//! them.
//!
//! A fetch used to prune: a remembered branch the remote no longer had was simply forgotten.
//! That's right for a teammate's branch merged and deleted, but a repository copied with its
//! `.git` folder, then pointed at a new, empty one, forgot every branch it only remembered,
//! with the work on them.

use std::collections::{HashMap, HashSet};

use crate::error::Result;
use crate::git::{Git, without_credentials};

mod kept;
mod moving;

pub use kept::{RememberedBranch, set_aside_branches};
pub(super) use kept::{forget_remembered, keep_remembered, last_commit};
use moving::tracking;
pub(super) use moving::{Move, move_remote};
pub use moving::{MoveCheck, RememberedChoice, move_check};

/// Where a remembered branch the remote no longer has is set aside, when its work isn't
/// anywhere else here: `refs/tributary/gone/<remote>/<branch>`, until it's kept as a branch
/// or forgotten.
pub(super) const SET_ASIDE: &str = "refs/tributary/gone/";
/// Where a remembered branch is set aside when its remote was pointed at a new address (outside
/// Tributary) that doesn't have it, whether or not its work is anywhere else here:
/// `refs/tributary/moved/<remote>/<branch>`. A branch's name matters as much as its commits
/// when a repository moves: `main` holds nothing `develop` doesn't, but it's still `main`.
pub(super) const MOVED: &str = "refs/tributary/moved/";

/// The branches `remote` (a remote's name, or an address) has now, asked of it: each one's
/// name and commit.
pub(super) fn heads_at(git: &Git, remote: &str) -> Result<HashMap<String, String>> {
    if remote.starts_with('-') {
        return Err(format!("\"{remote}\" isn't a remote.").into());
    }
    let listing = git.run(&["ls-remote", "--heads", remote])?;
    Ok(listing
        .lines()
        .filter_map(|line| {
            let (id, name) = line.split_once('\t')?;
            Some((name.strip_prefix("refs/heads/")?.to_owned(), id.to_owned()))
        })
        .collect())
}

/// `remote`'s branches as remembered from its last fetch (not its HEAD): each one's name
/// and commit.
pub(super) fn remembered(git: &Git, remote: &str) -> Result<Vec<(String, String)>> {
    let prefix = format!("refs/remotes/{remote}/");
    let listing = git.run(&[
        "for-each-ref",
        "--format=%(refname)%00%(objectname)%00%(symref)",
        &prefix,
    ])?;
    Ok(listing
        .lines()
        .filter_map(|line| {
            let mut fields = line.split('\0');
            let (reference, id, symref) = (fields.next()?, fields.next()?, fields.next()?);
            // origin/HEAD only names another one.
            if !symref.is_empty() {
                return None;
            }
            Some((reference.strip_prefix(&prefix)?.to_owned(), id.to_owned()))
        })
        .collect())
}

/// How many of `tip`'s commits aren't on any branch, tag or remote branch here, but those
/// remote branches in `leaving` (`origin/feature`), which are going.
pub(super) fn only_in(git: &Git, tip: &str, leaving: &[String]) -> Result<u32> {
    let mut args = vec![
        "rev-list".to_owned(),
        "--count".to_owned(),
        tip.to_owned(),
        "--not".to_owned(),
        "--branches".to_owned(),
        "--tags".to_owned(),
    ];
    // Each applies to the --remotes after it. (A branch's name can't have a glob's * ? [.)
    args.extend(leaving.iter().map(|name| format!("--exclude={name}")));
    args.push("--remotes".to_owned());
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    Ok(git.run(&args)?.trim().parse().unwrap_or(0))
}

/// Whether `tip`'s changes are in `base` already: merged, or put there by a rebase or a
/// squash (the same changes, in new commits), as a pull request merged on GitHub usually is.
fn landed(git: &Git, base: &str, tip: &str) -> bool {
    // A rebase: each commit's changes are in `base` ("-"), none of them only here ("+").
    let Ok(cherry) = git.run(&["cherry", base, tip]) else {
        return false;
    };
    if !cherry.lines().any(|line| line.starts_with('+')) {
        return true;
    }
    // A squash: all of them together, as one commit, are in `base`.
    let Ok(start) = git.run(&["merge-base", base, tip]) else {
        return false;
    };
    let Ok(tree) = git.run(&["rev-parse", &format!("{tip}^{{tree}}")]) else {
        return false;
    };
    // Who made it doesn't matter (nothing points at it), but git won't make one without.
    let squashed = git.run_with_env(
        &[
            "commit-tree",
            tree.trim(),
            "-p",
            start.trim(),
            "-m",
            "Tributary: was it squashed?",
        ],
        &[
            ("GIT_AUTHOR_NAME", "Tributary"),
            ("GIT_AUTHOR_EMAIL", "tributary@localhost"),
            ("GIT_COMMITTER_NAME", "Tributary"),
            ("GIT_COMMITTER_EMAIL", "tributary@localhost"),
        ],
    );
    let Ok(squashed) = squashed else {
        return false;
    };
    git.run(&["cherry", base, squashed.trim()])
        .is_ok_and(|cherry| cherry.lines().all(|line| line.starts_with('-')))
}

/// The remote branch a remote's pull requests go into: what its HEAD names, or main or
/// master, if the remote still has it (`theirs`).
fn main_branch(git: &Git, remote: &str, theirs: &HashMap<String, String>) -> Option<String> {
    let named = git
        .run(&[
            "symbolic-ref",
            "--quiet",
            &format!("refs/remotes/{remote}/HEAD"),
        ])
        .ok()
        .and_then(|target| {
            target
                .trim()
                .strip_prefix(&format!("refs/remotes/{remote}/"))
                .map(str::to_owned)
        });
    named
        .into_iter()
        .chain(["main".to_owned(), "master".to_owned()])
        .find(|name| theirs.contains_key(name))
        .map(|name| format!("refs/remotes/{remote}/{name}"))
}

/// After a fetch that didn't prune: forget the remembered branches each remote no longer has,
/// as `--prune` would, but set aside those holding commits found nowhere else here (and not
/// merged, rebased or squashed into the remote's main branch), under [`SET_ASIDE`], for the
/// person to keep or forget. A remote that can't be asked keeps all of its. How many were set
/// aside.
pub(super) fn tidy_gone(git: &Git, remotes: &[String]) -> SetAside {
    let mut set_aside = SetAside::default();
    for remote in remotes {
        // Left out of `fetch --all`, so not fetched: nothing to tidy, and asking it could ask
        // for a sign-in nobody expects.
        if skips_fetch_all(git, remote) {
            continue;
        }
        let (Ok(theirs), Ok(ours)) = (heads_at(git, remote), remembered(git, remote)) else {
            continue;
        };
        // Pointed at a new address since the last fetch, outside Tributary, or at one that
        // has none of the branches it remembers (an empty one, for a copied repository): the
        // branches it remembers are the old address's, and every one the new address lacks
        // is kept, even with no commits of its own, as the repository is moving.
        let moved = address_moved(git, remote)
            || (!ours.is_empty() && ours.iter().all(|(name, _)| !theirs.contains_key(name)));
        let tracked: HashSet<String> = tracking(git, remote)
            .unwrap_or_default()
            .into_iter()
            .map(|(_, target)| target)
            .collect();
        let gone: Vec<&(String, String)> = ours
            .iter()
            .filter(|(name, _)| !theirs.contains_key(name))
            .collect();
        let leaving: Vec<String> = gone
            .iter()
            .map(|(name, _)| format!("{remote}/{name}"))
            .collect();
        let main = main_branch(git, remote, &theirs);
        for (name, id) in gone {
            let reference = format!("refs/remotes/{remote}/{name}");
            // A branch here pushes to it: that one keeps it, and Push branches offers it.
            let aside = if moved && !tracked.contains(name) {
                Some(format!("{MOVED}{remote}/{name}"))
            } else {
                let unique = only_in(git, id, &leaving).unwrap_or(1);
                (unique > 0 && !main.as_deref().is_some_and(|main| landed(git, main, id)))
                    .then(|| format!("{SET_ASIDE}{remote}/{name}"))
            };
            if let Some(aside) = aside {
                if git.run(&["update-ref", &aside, id]).is_err() {
                    continue;
                }
                if moved {
                    set_aside.moved += 1;
                } else {
                    set_aside.work += 1;
                }
            }
            let _ = git.run(&["update-ref", "-d", &reference, id]);
        }
        remember_address(git, remote);
    }
    set_aside
}

/// Whether `remote.<remote>.skipFetchAll` is set: `fetch --all` leaves it out.
fn skips_fetch_all(git: &Git, remote: &str) -> bool {
    git.run(&[
        "config",
        "--type=bool",
        "--get",
        &format!("remote.{remote}.skipFetchAll"),
    ])
    .is_ok_and(|value| value.trim() == "true")
}

/// What a fetch set aside (see [`tidy_gone`]).
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct SetAside {
    /// Branches the remote no longer has, with work found nowhere else here.
    pub work: usize,
    /// Branches a remote's new address doesn't have.
    pub moved: usize,
}

/// Where a remote's address is remembered from its last fetch, to tell when it's been pointed
/// somewhere new: `tributary.<remote>.fetchedfrom` in the repository's config.
fn address_key(remote: &str) -> String {
    format!("tributary.{remote}.fetchedfrom")
}

/// `remote`'s address now, without a password or token in it.
fn address_of(git: &Git, remote: &str) -> Option<String> {
    git.run(&["remote", "get-url", "--", remote])
        .ok()
        .map(|url| without_credentials(url.trim()))
}

/// Whether `remote` was pointed at a new address since its last fetch. Not known (before its
/// first fetch since this was remembered) is taken as no.
fn address_moved(git: &Git, remote: &str) -> bool {
    let Ok(before) = git.run(&["config", "--local", "--get", &address_key(remote)]) else {
        return false;
    };
    address_of(git, remote).is_some_and(|now| now != before.trim())
}

/// Remember `remote`'s address as the one its branches came from.
pub(super) fn remember_address(git: &Git, remote: &str) {
    let key = address_key(remote);
    let Some(now) = address_of(git, remote) else {
        return;
    };
    let before = git.run(&["config", "--local", "--get", &key]).ok();
    if before.as_deref().map(str::trim) != Some(now.as_str()) {
        let _ = git.run(&["config", "--local", &key, &now]);
    }
}
