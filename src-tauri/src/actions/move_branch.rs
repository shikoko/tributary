//! Moving a branch to another commit, like `git branch --force`: what it would leave
//! behind, and moving one that isn't checked out (pushing it there too, if asked).

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::backups::{BackupEvent, back_up};
use super::remote::push_target;
use super::support::ref_id;
use super::validate::{commit_id, current_branch};
use crate::error::{Error, Result};
use crate::git::{Git, Progress};

/// What moving a branch to a commit would do.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BranchMove {
    /// The commit the branch is on now.
    pub from: String,
    /// Commits it gets: the commit's history that the branch hasn't got.
    pub forward: u32,
    /// Commits it no longer has afterwards.
    pub back: u32,
    /// Of those, the ones no other branch, remote branch or tag has: they'd be on no branch.
    pub left: u32,
    /// Where pushing it goes, for a branch that tracks a remote branch.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub push: Option<MovePush>,
}

/// Pushing a moved branch to the remote branch it goes to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MovePush {
    /// The remote, like "origin".
    pub remote: String,
    /// The remote branch, as it's called here: "origin/testing".
    pub name: String,
    /// Commits the remote branch has (as last fetched) that the commit hasn't: pushing
    /// replaces them, so it's a force push.
    pub replaced: u32,
}

/// What moving local branch `branch` to commit `to` would do.
pub fn branch_move(path: &Path, branch: &str, to: &str) -> Result<BranchMove> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let folder = repo.workdir().unwrap_or_else(|| repo.git_dir()).to_owned();
    let git = Git::find(folder)?.in_background();
    let from = ref_id(&repo, &format!("refs/heads/{branch}"))
        .ok_or_else(|| format!("There's no branch called {branch}."))?
        .to_string();
    let to = commit_id(&repo, to)?.to_string();
    let (back, forward) = left_right(&git, &from, &to)?;
    // Its own commits that nothing else has, other branches, remote branches and tags.
    let left = if back == 0 {
        0
    } else {
        let exclude = format!("--exclude={branch}");
        count(
            &git,
            &[
                "rev-list",
                "--count",
                &from,
                "--not",
                &to,
                &exclude,
                "--branches",
                "--tags",
                "--remotes",
            ],
        )?
    };
    let push = push_target(&repo, branch).and_then(|(remote, remote_branch)| {
        let leaf = remote_branch.strip_prefix("refs/heads/")?;
        let name = format!("{remote}/{leaf}");
        let replaced = match ref_id(&repo, &format!("refs/remotes/{name}")) {
            Some(there) => count(
                &git,
                &["rev-list", "--count", &there.to_string(), "--not", &to],
            )
            .ok()?,
            None => 0,
        };
        Some(MovePush {
            remote,
            name,
            replaced,
        })
    });
    Ok(BranchMove {
        from,
        forward,
        back,
        left,
        push,
    })
}

/// The commits `a` has that `b` hasn't, and those `b` has that `a` hasn't.
fn left_right(git: &Git, a: &str, b: &str) -> Result<(u32, u32)> {
    let counts = git.run(&["rev-list", "--count", "--left-right", &format!("{a}...{b}")])?;
    let mut numbers = counts.split_whitespace().map(|n| n.parse().unwrap_or(0));
    Ok((numbers.next().unwrap_or(0), numbers.next().unwrap_or(0)))
}

fn count(git: &Git, args: &[&str]) -> Result<u32> {
    Ok(git.run(args)?.trim().parse().unwrap_or(0))
}

/// Move `branch`, which isn't checked out, from `from` to `to`, when it's still at `from`.
/// With `push`, it's pushed to the remote branch it goes to as well, which moves there too:
/// a force push (with a lease) when that leaves commits behind on the remote. When the push
/// fails, the branch is moved back, so nothing has changed. Where it was is kept in Restore.
pub(super) fn move_branch_to(
    repo: &gix::Repository,
    git: &Git,
    branch: String,
    from: String,
    to: String,
    push: bool,
    on_progress: &dyn Fn(Progress),
) -> Result<String> {
    if current_branch(repo).ok().as_deref() == Some(branch.as_str()) {
        return Err(
            format!("{branch} is checked out, so it's moved by resetting it instead.").into(),
        );
    }
    let full = format!("refs/heads/{branch}");
    let from = commit_id(repo, &from)?;
    let to = commit_id(repo, &to)?;
    if ref_id(repo, &full) != Some(from) {
        return Err(format!("{branch} has moved since, so it's left as it is.").into());
    }
    let target = if push {
        Some(push_target(repo, &branch).ok_or_else(|| {
            Error::from(format!(
                "{branch} doesn't go with a remote branch, so it can't be pushed from here."
            ))
        })?)
    } else {
        None
    };
    let (from_hex, to_hex) = (from.to_string(), to.to_string());
    let short = to.to_hex_with_len(7).to_string();
    // git refuses to move a branch that's checked out in another working tree.
    git.run(&["branch", "--force", "--end-of-options", &branch, &to_hex])?;
    let Some((remote, remote_branch)) = target else {
        back_up(repo, git, &full, BackupEvent::Reset, from);
        return Ok(format!("Moved {branch} to {short}"));
    };
    // What the remote branch had when it was last fetched: a push that leaves some of it
    // behind is a force push, which stops if someone has pushed since.
    let tracking = remote_branch
        .strip_prefix("refs/heads/")
        .map(|leaf| format!("refs/remotes/{remote}/{leaf}"));
    let there = tracking.as_deref().and_then(|name| ref_id(repo, name));
    let forced = there.is_some_and(|there| {
        git.run(&["merge-base", "--is-ancestor", &there.to_string(), &to_hex])
            .is_err()
    });
    let mut args = vec!["push".to_owned(), "--progress".to_owned()];
    if let Some(there) = there.filter(|_| forced) {
        args.push(format!("--force-with-lease={remote_branch}:{there}"));
    }
    args.extend([remote.clone(), format!("{full}:{remote_branch}")]);
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    if let Err(error) = git.run_progress(&args, on_progress) {
        // Not pushed: the branch goes back where it was, so nothing has changed.
        let _ = git.run(&["branch", "--force", "--end-of-options", &branch, &from_hex]);
        return Err(super::hooks::explain(git, error, true));
    }
    back_up(repo, git, &full, BackupEvent::Reset, from);
    if let (Some(tracking), Some(there)) = (tracking.filter(|_| forced), there) {
        back_up(repo, git, &tracking, BackupEvent::ForcePushed, there);
    }
    Ok(format!(
        "Moved {branch} to {short} and {} it to {remote}",
        if forced { "force pushed" } else { "pushed" }
    ))
}
