//! Which remote a branch pushes to and pulls from, and setting where Push sends it (see
//! `remote`).

use gix::bstr::ByteSlice;

use crate::actions::validate::{known_remote, require_ref};
use crate::error::{Error, Result};
use crate::git::Git;
use crate::said::{Said, said};

/// Where `branch` pushes to, for a branch with an upstream: its remote and the remote
/// branch there. That's the remote branch it tracks, unless it pushes to another remote
/// (`branch.<name>.pushRemote` or `remote.pushDefault`): there it goes by its own name, as
/// git pushes it.
pub(in crate::actions) fn push_target(
    repo: &gix::Repository,
    branch: &str,
) -> Option<(String, String)> {
    let remote = remote_name(repo, branch, gix::remote::Direction::Push)?;
    let full_name: gix::refs::FullName = format!("refs/heads/{branch}").try_into().ok()?;
    let merge = repo
        .branch_remote_ref_name(full_name.as_ref(), gix::remote::Direction::Fetch)?
        .ok()?;
    let merge = merge.as_bstr().to_str().ok()?.to_owned();
    if !merge.starts_with("refs/") {
        return None;
    }
    if remote_name(repo, branch, gix::remote::Direction::Fetch).as_deref() != Some(&remote) {
        return Some((remote, format!("refs/heads/{branch}")));
    }
    Some((remote, merge))
}

/// The remote `branch` is set to go with, for `direction`, by name: `None` when it has none,
/// or it's an address instead.
fn remote_name(
    repo: &gix::Repository,
    branch: &str,
    direction: gix::remote::Direction,
) -> Option<String> {
    let name = repo.branch_remote_name(branch, direction)?;
    let name = name.as_bstr().to_str().ok()?;
    (!name.starts_with('-')).then(|| name.to_owned())
}

/// The remote `branch` is set to push to, when that's one of the repository's remotes:
/// its own (`branch.<name>.pushRemote`), the default (`remote.pushDefault`), or the one it
/// pulls from.
pub(in crate::actions) fn push_remote(repo: &gix::Repository, branch: &str) -> Option<String> {
    let remote = remote_name(repo, branch, gix::remote::Direction::Push)?;
    repo.remote_names()
        .iter()
        .any(|name| name.to_str_lossy() == remote)
        .then_some(remote)
}

/// The remote `branch` pushes to now, if any: where Push sends it.
fn usual_remote(repo: &gix::Repository, branch: &str) -> Option<String> {
    push_remote(repo, branch).or_else(|| default_remote(repo).ok())
}

/// Have Push send `branch` to `remote` from now on (`branch.<name>.pushRemote`), while it
/// still pulls from where it did. The remote it would go to anyway needs no setting of its
/// own, so choosing that takes the setting away.
pub(in crate::actions) fn set_push_remote(
    repo: &gix::Repository,
    git: &Git,
    branch: String,
    remote: String,
) -> Result<Said> {
    require_ref(repo, &format!("refs/heads/{branch}"), &branch)?;
    let remote = known_remote(repo, &remote)?;
    let key = format!("branch.{branch}.pushRemote");
    let own = git
        .run(&["config", "--get", &key])
        .ok()
        .filter(|value| !value.trim().is_empty());
    if own.is_some() {
        git.run(&["config", "--unset-all", &key])?;
    }
    // Where it goes without a setting of its own, now that it has none.
    let fresh =
        crate::repo::open_at(repo.git_dir()).map_err(|error| Error::from(error.to_string()))?;
    if usual_remote(&fresh, &branch).as_deref() != Some(remote.as_str()) {
        git.run(&["config", &key, &remote])?;
    }
    Ok(said!("done.branchPushesToRemoteFromNowOn", branch, remote))
}

/// The remote to push a branch without an upstream to: the configured default,
/// `origin`, or the only remote there is.
pub(in crate::actions) fn default_remote(repo: &gix::Repository) -> Result<String, Error> {
    let names: Vec<String> = repo
        .remote_names()
        .iter()
        .map(|name| name.to_str_lossy().into_owned())
        .collect();
    let configured = repo
        .remote_default_name(gix::remote::Direction::Push)
        .map(|name| name.to_str_lossy().into_owned());
    let remote = configured
        .filter(|name| names.contains(name))
        .or_else(|| names.iter().find(|name| *name == "origin").cloned())
        .or_else(|| (names.len() == 1).then(|| names[0].clone()))
        .ok_or_else(|| {
            if names.is_empty() {
                "This repository has no remote to push to.".to_owned()
            } else {
                format!(
                    "This branch has no upstream and there are several remotes ({}). Push it once with git to choose one.",
                    names.join(", ")
                )
            }
        })?;
    if remote.starts_with('-') {
        return Err(format!("Unsupported remote name {remote}").into());
    }
    Ok(remote)
}

/// Names in words: "origin", "origin and upstream", "origin, upstream and mirror".
pub(super) fn in_words(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}
