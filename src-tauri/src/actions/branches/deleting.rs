//! Deleting local and remote branches, and bringing deleted ones back (see `branches`).

use gix::ObjectId;
use gix::bstr::ByteSlice;

use crate::actions::BranchTip;
use crate::actions::backups::{BackupEvent, back_up, split_remote_branch};
use crate::actions::support::ref_id;
use crate::actions::validate::{check_new_branch_name, commit_id, current_branch, require_ref};
use crate::error::{Error, Result};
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
        return Err(format!("{name} is checked out. Check out another branch first.").into());
    }
    let full_name = format!("refs/heads/{name}");
    let before = ref_id(repo, &full_name);
    git.run(&["branch", if force { "-D" } else { "-d" }, &name])?;
    if let Some(id) = before {
        back_up(repo, git, &full_name, BackupEvent::Deleted, id);
    }
    Ok(said!("done.deletedBranchName", name))
}

/// Delete several local branches (pruning), each only if it still points at the
/// commit given. The ones that can't be deleted are reported; the rest still go.
pub(in crate::actions) fn delete_branches(
    repo: &gix::Repository,
    git: &Git,
    branches: Vec<BranchTip>,
) -> Result<String> {
    let current = current_branch(repo).ok();
    let mut deleted = Vec::new();
    let mut failed = Vec::new();
    for tip in &branches {
        let result = (|| {
            let full_name = format!("refs/heads/{}", tip.name);
            require_ref(repo, &full_name, &tip.name)?;
            if current.as_deref() == Some(tip.name.as_str()) {
                return Err(Error::from("it's checked out"));
            }
            let now = repo
                .find_reference(full_name.as_str())
                .ok()
                .and_then(|mut reference| reference.peel_to_id().ok())
                .map(|id| id.to_string());
            if now.as_deref() != Some(tip.id.as_str()) {
                return Err(Error::from("it has new commits since"));
            }
            // The commits were checked against the base branch (which may be a
            // remote one, where `-d` only knows about the checked-out branch).
            git.run(&["branch", "-D", &tip.name])?;
            if let Ok(id) = ObjectId::from_hex(tip.id.as_bytes()) {
                back_up(repo, git, &full_name, BackupEvent::Deleted, id);
            }
            Ok(())
        })();
        match result {
            Ok(()) => deleted.push(tip.name.clone()),
            Err(error) => failed.push(format!("{} ({})", tip.name, error.to_string().trim())),
        }
    }
    if deleted.is_empty() {
        return Err(format!("Couldn't delete {}", failed.join(", ")).into());
    }
    let mut message = match deleted.as_slice() {
        [one] => format!("Deleted branch {one}"),
        _ => format!("Deleted {} branches", deleted.len()),
    };
    if !failed.is_empty() {
        message.push_str(&format!(". Couldn't delete {}", failed.join(", ")));
    }
    Ok(message)
}

/// Put back deleted branches, with the upstream they had (undoing a prune).
pub(in crate::actions) fn restore_branches(
    repo: &gix::Repository,
    git: &Git,
    branches: Vec<BranchTip>,
) -> Result<String> {
    let mut restored = 0;
    let mut failed = Vec::new();
    for tip in &branches {
        // Already there, as it was (it was never deleted): nothing to do.
        let existing = repo
            .try_find_reference(format!("refs/heads/{}", tip.name).as_str())
            .ok()
            .flatten()
            .and_then(|mut reference| reference.peel_to_id().ok())
            .map(|id| id.to_string());
        if existing.as_deref() == Some(tip.id.as_str()) {
            continue;
        }
        let result = (|| {
            check_new_branch_name(repo, git, &tip.name)?;
            let id = commit_id(repo, &tip.id)?;
            git.run(&["branch", &tip.name, &id.to_string()])?;
            if let (Some(remote), Some(merge)) = (&tip.remote, &tip.merge)
                && !remote.starts_with('-')
                && merge.starts_with("refs/")
            {
                git.run(&["config", &format!("branch.{}.remote", tip.name), remote])?;
                git.run(&["config", &format!("branch.{}.merge", tip.name), merge])?;
            }
            Ok::<(), Error>(())
        })();
        match result {
            Ok(()) => restored += 1,
            Err(error) => failed.push(format!("{} ({})", tip.name, error.to_string().trim())),
        }
    }
    if restored == 0 {
        if failed.is_empty() {
            return Ok("Nothing to restore: the branches are all there".into());
        }
        return Err(format!("Couldn't restore {}", failed.join(", ")).into());
    }
    let mut message = if restored == 1 {
        format!("Restored branch {}", branches[0].name)
    } else {
        format!("Restored {restored} branches")
    };
    if !failed.is_empty() {
        message.push_str(&format!(". Couldn't restore {}", failed.join(", ")));
    }
    Ok(message)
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
        .ok_or_else(|| format!("{name} isn't a remote branch."))?;
    let is_remote = repo
        .remote_names()
        .iter()
        .any(|known| known.to_str_lossy() == remote);
    if !is_remote || branch.starts_with('-') {
        return Err(format!("{name} isn't a remote branch.").into());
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
        return Err(format!("{name} exists again, so it wasn't pushed back.").into());
    }
    let refspec = format!("{id}:refs/heads/{branch}");
    git.run_progress(&["push", "--progress", &remote, &refspec], on_progress)?;
    Ok(said!("done.pushedBranchBackToRemote", branch, remote))
}
