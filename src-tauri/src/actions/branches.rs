//! Checking out, creating, deleting, renaming and resetting branches.

use super::backups::{BackupEvent, back_up};
use super::lfs_count::checkout_counting;
use super::support::ref_id;
use super::validate::{check_new_branch_name, commit_id, current_branch, require_ref};
use crate::error::Result;
use crate::git::{Git, Progress};

mod deleting;
mod pruning;
mod upstream;

use crate::said::{Said, said};
pub(super) use deleting::{delete_branch, delete_remote_branch, restore_remote_branch};
pub(super) use pruning::{delete_branches, restore_branches};
pub(super) use upstream::set_upstream;
pub use upstream::{RemoteBranchChoice, UpstreamChoices, upstream_choices};

/// `git reset --hard <id>` on the checked-out branch.
pub(super) fn reset_hard(repo: &gix::Repository, git: &Git, id: String) -> Result<Said> {
    let id = commit_id(repo, &id)?;
    let branch = current_branch(repo).unwrap_or_else(|_| "HEAD".into());
    let full_name = format!("refs/heads/{branch}");
    let before = ref_id(repo, &full_name);
    git.run(&["reset", "--hard", "--quiet", &id.to_string()])?;
    if let Some(before) = before.filter(|before| *before != id) {
        back_up(repo, git, &full_name, BackupEvent::Reset, before);
    }
    Ok(said!(
        "done.resetBranchToId",
        branch,
        id = id.to_hex_with_len(7).to_string()
    ))
}

/// Switch to a local branch.
pub(super) fn checkout_branch(
    repo: &gix::Repository,
    git: &Git,
    name: String,
    on_progress: &dyn Fn(Progress),
) -> Result<Said> {
    require_ref(repo, &format!("refs/heads/{name}"), &name)?;
    checkout_counting(
        repo,
        git,
        &["switch", "--progress", &name],
        &format!("refs/heads/{name}"),
        on_progress,
    )?;
    Ok(said!("done.checkedOutName", name))
}

/// Create a local branch tracking a remote branch like `origin/feature`, and switch to it.
pub(super) fn checkout_remote_branch(
    repo: &gix::Repository,
    git: &Git,
    name: String,
    on_progress: &dyn Fn(Progress),
) -> Result<String> {
    require_ref(repo, &format!("refs/remotes/{name}"), &name)?;
    let local = name
        .split_once('/')
        .map_or(name.as_str(), |(_, branch)| branch);
    let Some(local_id) = ref_id(repo, &format!("refs/heads/{local}")) else {
        checkout_counting(
            repo,
            git,
            &["switch", "--progress", "--track", &name],
            &format!("refs/remotes/{name}"),
            on_progress,
        )?;
        return Ok(format!("Checked out {local}, tracking {name}"));
    };
    // There's a local branch already: check it out, and when it only lags behind the
    // remote one (and tracks it, or nothing), bring it up to date: a fast-forward.
    let remote_id = ref_id(repo, &format!("refs/remotes/{name}"))
        .ok_or_else(|| said!("failed.theresNoName", name))?;
    let upstream = git
        .run(&[
            "rev-parse",
            "--abbrev-ref",
            &format!("{local}@{{upstream}}"),
        ])
        .ok()
        .map(|upstream| upstream.trim().to_owned());
    let tracks = upstream.as_deref().is_none_or(|upstream| upstream == name);
    let current = current_branch(repo).ok().as_deref() == Some(local);
    let behind = remote_id != local_id
        && git
            .run(&[
                "merge-base",
                "--is-ancestor",
                &local_id.to_string(),
                &remote_id.to_string(),
            ])
            .is_ok();
    if !tracks || !behind {
        if !current {
            checkout_counting(
                repo,
                git,
                &["switch", "--progress", local],
                &format!("refs/heads/{local}"),
                on_progress,
            )?;
        }
        let ahead = remote_id != local_id
            && git
                .run(&[
                    "merge-base",
                    "--is-ancestor",
                    &remote_id.to_string(),
                    &local_id.to_string(),
                ])
                .is_ok();
        return Ok(if remote_id == local_id {
            format!("Checked out {local}, the same as {name}")
        } else if !tracks {
            format!(
                "Checked out {local} (it tracks {}, not {name})",
                upstream.unwrap_or_default()
            )
        } else if ahead {
            format!("Checked out {local}, which is ahead of {name}")
        } else {
            format!(
                "Checked out {local}: it and {name} have both changed, so it wasn't updated (pull to merge them)"
            )
        });
    }
    let behind_by = git
        .run(&["rev-list", "--count", &format!("{local_id}..{remote_id}")])
        .ok()
        .and_then(|count| count.trim().parse::<usize>().ok())
        .unwrap_or(0);
    let commits = if behind_by == 1 {
        "1 commit".to_owned()
    } else {
        format!("{behind_by} commits")
    };
    if current {
        checkout_counting(
            repo,
            git,
            &["merge", "--ff-only", "--progress", &name],
            &name,
            on_progress,
        )?;
    } else {
        // Move the branch first, so its files are only checked out once (at the new commit),
        // and only if it's still where it was.
        git.run(&[
            "update-ref",
            "-m",
            &format!("Tributary: fast-forward to {name}"),
            &format!("refs/heads/{local}"),
            &remote_id.to_string(),
            &local_id.to_string(),
        ])?;
        if let Err(error) = checkout_counting(
            repo,
            git,
            &["switch", "--progress", local],
            &format!("refs/heads/{local}"),
            on_progress,
        ) {
            return Err(format!("Brought {local} up to date with {name} ({commits}), but couldn't check it out: {error}").into());
        }
    }
    if upstream.is_none() {
        let _ = git.run(&[
            "branch",
            "--quiet",
            &format!("--set-upstream-to={name}"),
            local,
        ]);
    }
    Ok(format!(
        "Checked out {local} and brought it up to date with {name} ({commits})"
    ))
}

/// Check out a commit without a branch (detached HEAD).
pub(super) fn checkout_commit(
    repo: &gix::Repository,
    git: &Git,
    id: String,
    on_progress: &dyn Fn(Progress),
) -> Result<String> {
    let id = commit_id(repo, &id)?;
    let id_text = id.to_string();
    checkout_counting(
        repo,
        git,
        &["switch", "--progress", "--detach", &id_text],
        &id_text,
        on_progress,
    )?;
    Ok(format!(
        "Checked out {} (detached HEAD)",
        id.to_hex_with_len(7)
    ))
}

/// Create a branch at a commit, and optionally switch to it.
pub(super) fn create_branch(
    repo: &gix::Repository,
    git: &Git,
    name: String,
    id: String,
    checkout: bool,
    on_progress: &dyn Fn(Progress),
) -> Result<Said> {
    let name = name.trim().to_owned();
    check_new_branch_name(repo, git, &name)?;
    let id = commit_id(repo, &id)?.to_string();
    if checkout {
        checkout_counting(
            repo,
            git,
            &["switch", "--progress", "--create", &name, &id],
            &id,
            on_progress,
        )?;
        Ok(said!("done.createdAndCheckedOutName", name))
    } else {
        git.run(&["branch", &name, &id])?;
        Ok(said!("done.createdName", name))
    }
}

/// `git reset --soft <id>`: move the branch, keeping all changes staged. Where it was is
/// kept, as a hard reset's is.
pub(super) fn reset_soft(repo: &gix::Repository, git: &Git, id: String) -> Result<String> {
    let id = commit_id(repo, &id)?;
    let branch = current_branch(repo).unwrap_or_else(|_| "HEAD".into());
    let full_name = format!("refs/heads/{branch}");
    let before = ref_id(repo, &full_name);
    git.run(&["reset", "--soft", "--quiet", &id.to_string()])?;
    if let Some(before) = before.filter(|before| *before != id) {
        back_up(repo, git, &full_name, BackupEvent::Reset, before);
    }
    // Undoing a new message moves the branch back with nothing to stage.
    let staged = git.run(&["diff", "--cached", "--quiet"]).is_err();
    Ok(format!(
        "Moved {branch} back to {}{}",
        id.to_hex_with_len(7),
        if staged {
            "; the changes are staged"
        } else {
            ""
        }
    ))
}

/// Rename a local branch.
pub(super) fn rename_branch(
    repo: &gix::Repository,
    git: &Git,
    name: String,
    new_name: String,
) -> Result<Said> {
    require_ref(repo, &format!("refs/heads/{name}"), &name)?;
    let new_name = new_name.trim();
    check_new_branch_name(repo, git, new_name)?;
    git.run(&["branch", "--move", &name, new_name])?;
    Ok(said!("done.renamedNameToNewName", name, newName = new_name))
}
