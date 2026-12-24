//! Deleting local and remote branches, and bringing deleted ones back (see `branches`).

use gix::bstr::ByteSlice;

use crate::actions::backups::{BackupEvent, back_up, split_remote_branch};
use crate::actions::support::ref_id;
use crate::actions::validate::{commit_id, current_branch, require_ref};
use crate::error::Result;
use crate::git::{Git, Progress};
use crate::said::{Said, said};

/// Delete a local branch. Without `force`, git refuses if it isn't merged.
pub(in crate::actions) fn delete_branch(
    repo: &gix::Repository,
    git: &Git,
    name: String,
    force: bool,
) -> Result<Said> {
    require_ref(repo, &format!("refs/heads/{name}"), &name)?;
    if current_branch(repo).ok().as_deref() == Some(name.as_str()) {
        return Err(said!("failed.nameIsCheckedOutCheckOutAnother", name).into());
    }
    let full_name = format!("refs/heads/{name}");
    let before = ref_id(repo, &full_name);
    git.run(&["branch", if force { "-D" } else { "-d" }, &name])?;
    if let Some(id) = before {
        back_up(repo, git, &full_name, BackupEvent::Deleted, id);
    }
    Ok(said!("done.deletedBranchName", name))
}

/// Delete a branch like `origin/feature` from its remote.
pub(in crate::actions) fn delete_remote_branch(
    repo: &gix::Repository,
    git: &Git,
    name: String,
) -> Result<Said> {
    require_ref(repo, &format!("refs/remotes/{name}"), &name)?;
    let (remote, branch) = name
        .split_once('/')
        .ok_or_else(|| said!("failed.nameIsntARemoteBranch", name))?;
    let is_remote = repo
        .remote_names()
        .iter()
        .any(|known| known.to_str_lossy() == remote);
    if !is_remote || branch.starts_with('-') {
        return Err(said!("failed.nameIsntARemoteBranch", name).into());
    }
    let full_name = format!("refs/remotes/{name}");
    let before = ref_id(repo, &full_name);
    git.run(&["push", "--quiet", remote, "--delete", branch])?;
    if let Some(id) = before {
        back_up(repo, git, &full_name, BackupEvent::DeletedFromRemote, id);
    }
    Ok(said!("done.deletedBranchFromRemote", branch, remote))
}

/// Push a deleted remote branch like `origin/feature` back, at commit `id` (undo).
pub(in crate::actions) fn restore_remote_branch(
    repo: &gix::Repository,
    git: &Git,
    name: String,
    id: String,
    on_progress: &dyn Fn(Progress),
) -> Result<Said> {
    let (remote, branch) = split_remote_branch(repo, &name)?;
    let id = commit_id(repo, &id)?;
    if ref_id(repo, &format!("refs/remotes/{name}")).is_some() {
        return Err(said!("failed.nameExistsAgainSoItWasntPushed", name).into());
    }
    let refspec = format!("{id}:refs/heads/{branch}");
    git.run_progress(&["push", "--progress", &remote, &refspec], on_progress)?;
    Ok(said!("done.pushedBranchBackToRemote", branch, remote))
}
