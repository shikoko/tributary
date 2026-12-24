//! Moving a remote to a new address without losing the branches it remembered: checking
//! what the new one has first (see `remembered`).

use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::kept::{
    RememberedBranch, forget_remembered, keep_remembered, kept_reference, last_commit,
};
use super::{heads_at, only_in, remember_address, remembered};
use crate::actions::validate::known_remote;
use crate::error::{Error, Result};
use crate::git::{Git, Progress, without_credentials};

/// What moving a remote to a new address would do to its remembered branches (see
/// [`move_check`]).
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MoveCheck {
    /// The new address, without a password or token in it.
    pub address: String,
    /// Whether the new address answered: what it has is known. When it didn't, it's taken
    /// to have none of the remembered branches.
    pub reached: bool,
    /// Why it didn't answer.
    #[ts(optional = nullable)]
    pub problem: Option<String>,
    /// Remembered branches the new address doesn't have, with no branch here pushing to them:
    /// the next fetch would forget them. Each says how many of its commits are found nowhere
    /// else here (none for a `main` whose commits are all on `develop`, which is still worth
    /// copying). Newest first.
    pub missing: Vec<RememberedBranch>,
    /// Branches here that push to this remote, which the new address doesn't have: copying
    /// the remembered ones copies these too.
    pub local: Vec<String>,
}

/// Before pointing `remote` at `url`: what the new address has, and which remembered branches
/// it doesn't, which the next fetch would forget. When it has them all, the address can
/// simply change.
pub fn move_check(path: &Path, remote: String, url: String) -> Result<MoveCheck, Error> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let git = Git::find(repo.workdir().unwrap_or(repo.git_dir()).to_owned())?;
    let remote = known_remote(&repo, &remote)?;
    let url = url.trim().to_owned();
    if url.is_empty() || url.starts_with('-') || url.contains(char::is_whitespace) {
        return Err(format!("\"{url}\" isn't a remote's address.").into());
    }
    let (theirs, problem) = match heads_at(&git, &url) {
        Ok(theirs) => (Some(theirs), None),
        Err(e) => (None, Some(e.to_string())),
    };
    let has = |name: &str| {
        theirs
            .as_ref()
            .is_some_and(|theirs| theirs.contains_key(name))
    };
    let ours = remembered(&git, &remote)?;
    let tracked = tracking(&git, &remote)?;
    let targets: HashSet<&str> = tracked.iter().map(|(_, target)| target.as_str()).collect();
    let leaving: Vec<String> = ours
        .iter()
        .filter(|(name, _)| !has(name))
        .map(|(name, _)| format!("{remote}/{name}"))
        .collect();
    let mut missing = Vec::new();
    for (name, id) in ours.iter().filter(|(name, _)| !has(name)) {
        // A branch here pushes to it: that one is copied, in `local`.
        if targets.contains(name.as_str()) {
            continue;
        }
        let commits = only_in(&git, id, &leaving)?;
        let (summary, time) = last_commit(&git, id);
        missing.push(RememberedBranch {
            remote: remote.clone(),
            name: name.clone(),
            reference: format!("refs/remotes/{remote}/{name}"),
            commits,
            summary,
            time,
            moved: false,
        });
    }
    missing.sort_by(|a, b| b.time.cmp(&a.time).then_with(|| a.name.cmp(&b.name)));
    let local = tracked
        .into_iter()
        .filter(|(_, target)| !has(target))
        .map(|(local, _)| local)
        .collect();
    Ok(MoveCheck {
        address: without_credentials(&url),
        reached: theirs.is_some(),
        problem,
        missing,
        local,
    })
}

/// The branches here that pull from and push to `remote`: each one's name, and its branch's
/// name there.
pub(super) fn tracking(git: &Git, remote: &str) -> Result<Vec<(String, String)>> {
    let listing = git.run(&[
        "for-each-ref",
        "--format=%(refname:strip=2)%00%(upstream:remotename)%00%(upstream)",
        "refs/heads",
    ])?;
    let prefix = format!("refs/remotes/{remote}/");
    Ok(listing
        .lines()
        .filter_map(|line| {
            let mut fields = line.split('\0');
            let (name, upstream_remote, upstream) =
                (fields.next()?, fields.next()?, fields.next()?);
            (upstream_remote == remote)
                .then(|| upstream.strip_prefix(&prefix))
                .flatten()
                .map(|target| (name.to_owned(), target.to_owned()))
        })
        .collect())
}

/// What to do with a remote's remembered branches its new address doesn't have.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum RememberedChoice {
    /// Push them to the new address, with the branches here that push to it and the tags:
    /// the repository moves over whole.
    Copy,
    /// Make them branches here, to push when the person chooses.
    Keep,
    /// Forget them (with a backup in Restore).
    Forget,
}

/// A remote's move to a new address (see [`move_remote`]).
pub(in crate::actions) struct Move {
    pub remote: String,
    pub url: String,
    pub then: RememberedChoice,
    /// Its remembered branches the new address doesn't have.
    pub branches: Vec<String>,
    /// The branches here that push to it, which the new address doesn't have.
    pub local: Vec<String>,
}

/// Point a remote at its new address, and do `then` with `branches`, its remembered branches
/// the new address doesn't have (see [`move_check`]). Copying pushes `local`, the branches
/// here that push to it, too, and the tags.
pub(in crate::actions) fn move_remote(
    repo: &gix::Repository,
    git: &Git,
    Move {
        remote,
        url,
        then,
        branches,
        local,
    }: Move,
    on_progress: &dyn Fn(Progress),
) -> Result<String> {
    let remote = known_remote(repo, &remote)?;
    let moved = crate::actions::remote_settings::set_remote_url(git, remote.clone(), url, false)?;
    // Asked about here: the next fetch needn't ask again.
    remember_address(git, &remote);
    let address = git
        .run(&["remote", "get-url", "--", &remote])
        .map(|url| without_credentials(url.trim()))
        .unwrap_or_default();
    let references: Vec<String> = branches
        .iter()
        .map(|name| format!("refs/remotes/{remote}/{name}"))
        .collect();
    match then {
        RememberedChoice::Copy => {
            let targets: HashMap<String, String> = tracking(git, &remote)?.into_iter().collect();
            let mut refspecs: Vec<String> = Vec::new();
            let mut copied: HashSet<&str> = HashSet::new();
            for name in &local {
                let target = targets.get(name).cloned().unwrap_or_else(|| name.clone());
                refspecs.push(format!("refs/heads/{name}:refs/heads/{target}"));
            }
            for (name, reference) in branches.iter().zip(&references) {
                kept_reference(git, reference)?;
                if copied.insert(name) {
                    refspecs.push(format!("{reference}:refs/heads/{name}"));
                }
            }
            let mut args = vec!["push", "--progress", "--tags", remote.as_str()];
            args.extend(refspecs.iter().map(String::as_str));
            git.run_progress(&args, on_progress)?;
            let count = branches.len() + local.len();
            Ok(format!(
                "Moved {remote} to {address}, and copied {} there",
                if count == 1 {
                    "1 branch".to_owned()
                } else {
                    format!("{count} branches")
                }
            ))
        }
        RememberedChoice::Keep if !references.is_empty() => {
            let kept = keep_remembered(git, references)?;
            Ok(format!("Moved {remote} to {address}. {kept}"))
        }
        RememberedChoice::Forget if !references.is_empty() => {
            forget_remembered(repo, git, references)?;
            Ok(format!("Moved {remote} to {address}"))
        }
        _ => Ok(moved),
    }
}
