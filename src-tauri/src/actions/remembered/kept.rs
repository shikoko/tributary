//! The branches set aside when their remote no longer had them: listing them, keeping one as
//! a branch of its own, and forgetting them (see `remembered`).

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::{MOVED, SET_ASIDE, only_in};
use crate::actions::backups::{BackupEvent, back_up};
use crate::error::{Error, Result};
use crate::git::Git;

/// A remembered branch whose work isn't anywhere else here.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RememberedBranch {
    /// Its remote's, and its name there: `origin`, `feature/export`.
    pub remote: String,
    pub name: String,
    /// Where it's kept: `refs/remotes/origin/feature/export`, or set aside.
    pub reference: String,
    /// Its commits found nowhere else here: none when they're all on other branches too.
    pub commits: u32,
    /// Its last commit's summary, and when that was committed (seconds).
    pub summary: String,
    pub time: i64,
    /// Set aside because its remote was pointed at a new address that doesn't have it, rather
    /// than because the remote deleted it.
    pub moved: bool,
}

/// Its last commit's summary and time.
pub(in crate::actions) fn last_commit(git: &Git, id: &str) -> (String, i64) {
    git.run(&["log", "-1", "--format=%s%x00%ct", id])
        .ok()
        .and_then(|line| {
            let (summary, time) = line.trim_end().split_once('\0')?;
            Some((summary.to_owned(), time.parse().unwrap_or(0)))
        })
        .unwrap_or_default()
}

/// The branches a fetch set aside (see [`tidy_gone`]) whose work still isn't anywhere else
/// here, newest first: the person is asked whether to keep them as branches or forget them.
pub fn set_aside_branches(path: &Path) -> Result<Vec<RememberedBranch>, Error> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let git = Git::find(repo.workdir().unwrap_or(repo.git_dir()).to_owned())?;
    let listing = git.run(&[
        "for-each-ref",
        "--format=%(refname)%00%(objectname)",
        SET_ASIDE,
        MOVED,
    ])?;
    let mut found = Vec::new();
    for line in listing.lines() {
        let Some((reference, id)) = line.split_once('\0') else {
            continue;
        };
        let moved = reference.starts_with(MOVED);
        let Some((remote, name)) = reference
            .strip_prefix(SET_ASIDE)
            .or_else(|| reference.strip_prefix(MOVED))
            .and_then(|rest| rest.split_once('/'))
        else {
            continue;
        };
        let commits = only_in(&git, id, &[])?;
        if commits == 0 && !moved {
            // Its work is on a branch here now: nothing to keep.
            let _ = git.run(&["update-ref", "-d", reference, id]);
            continue;
        }
        let (summary, time) = last_commit(&git, id);
        found.push(RememberedBranch {
            remote: remote.to_owned(),
            name: name.to_owned(),
            reference: reference.to_owned(),
            commits,
            summary,
            time,
            moved,
        });
    }
    found.sort_by(|a, b| b.time.cmp(&a.time).then_with(|| a.name.cmp(&b.name)));
    Ok(found)
}

/// A name for a new branch here: `wanted`, or, taken, `wanted-kept`, `wanted-kept-2`…
fn free_name(git: &Git, wanted: &str) -> String {
    let taken = |name: &str| {
        git.run(&[
            "rev-parse",
            "--verify",
            "--quiet",
            &format!("refs/heads/{name}"),
        ])
        .is_ok()
    };
    if !taken(wanted) {
        return wanted.to_owned();
    }
    (1..)
        .map(|n| {
            if n == 1 {
                format!("{wanted}-kept")
            } else {
                format!("{wanted}-kept-{n}")
            }
        })
        .find(|name| !taken(name))
        .unwrap_or_else(|| format!("{wanted}-kept"))
}

/// "feature/export", "feature/export and release/1.2", or "3 branches".
fn named(names: &[String]) -> String {
    match names {
        [one] => one.clone(),
        [one, two] => format!("{one} and {two}"),
        _ => format!("{} branches", names.len()),
    }
}

/// `reference`, if it's one this module keeps (set aside, or a remembered branch of a remote),
/// as (remote, name, commit).
pub(super) fn kept_reference(git: &Git, reference: &str) -> Result<(String, String, String)> {
    let rest = reference
        .strip_prefix(SET_ASIDE)
        .or_else(|| reference.strip_prefix(MOVED))
        .or_else(|| reference.strip_prefix("refs/remotes/"))
        .ok_or_else(|| format!("{reference} isn't a remembered branch."))?;
    let (remote, name) = rest
        .split_once('/')
        .ok_or_else(|| format!("{reference} isn't a remembered branch."))?;
    let id = git
        .run(&[
            "rev-parse",
            "--verify",
            "--quiet",
            &format!("{reference}^{{commit}}"),
        ])
        .map_err(|_| format!("{reference} isn't here any more."))?;
    Ok((remote.to_owned(), name.to_owned(), id.trim().to_owned()))
}

/// Keep remembered branches (set aside, or a remote's) as branches here: one of each's
/// name (or, taken, `-kept`), tracking nothing, as the remote doesn't have it. A set-aside
/// one is then gone from where it was set aside.
pub(in crate::actions) fn keep_remembered(git: &Git, references: Vec<String>) -> Result<String> {
    if references.is_empty() {
        return Err("Choose a branch to keep.".into());
    }
    let mut made = Vec::new();
    for reference in &references {
        let (_, name, id) = kept_reference(git, reference)?;
        let local = free_name(git, &name);
        git.run(&["branch", "--no-track", "--", &local, &id])?;
        if reference.starts_with(SET_ASIDE) || reference.starts_with(MOVED) {
            let _ = git.run(&["update-ref", "-d", reference, &id]);
        }
        made.push(local);
    }
    Ok(format!(
        "Kept {} here, as {}",
        if made.len() == 1 {
            "a branch"
        } else {
            "branches"
        },
        named(&made)
    ))
}

/// Forget remembered branches (set aside, or a remote's), keeping a backup of each in
/// Restore, in case.
pub(in crate::actions) fn forget_remembered(
    repo: &gix::Repository,
    git: &Git,
    references: Vec<String>,
) -> Result<String> {
    if references.is_empty() {
        return Err("Choose a branch to forget.".into());
    }
    let mut names = Vec::new();
    for reference in &references {
        let (remote, name, id) = kept_reference(git, reference)?;
        if let Ok(object) = gix::ObjectId::from_hex(id.as_bytes()) {
            back_up(
                repo,
                git,
                &format!("refs/remotes/{remote}/{name}"),
                BackupEvent::DeletedFromRemote,
                object,
            );
        }
        git.run(&["update-ref", "-d", reference, &id])?;
        names.push(format!("{remote}/{name}"));
    }
    Ok(format!("Forgot {} (kept in Restore)", named(&names)))
}
