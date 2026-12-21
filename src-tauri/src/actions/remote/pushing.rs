//! Pushing a branch: to where it usually goes, or to another remote (see `remote`).

use super::targets::{default_remote, push_remote, push_target};
use super::unseen::files_not_on;
use crate::actions::Extra;
use crate::actions::backups::{BackupEvent, back_up};
use crate::actions::support::ref_id;
use crate::actions::validate::{current_branch, known_remote, require_ref};
use crate::error::{Error, Result};
use crate::git::{Git, Progress};
use crate::links;
use crate::said::{Said, said};

/// How a push treats a remote branch it would replace commits of.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::actions) enum Force {
    /// It doesn't: the remote branch must have everything that was pushed to it.
    No,
    /// It replaces what was there when it was last fetched (`--force-with-lease`), and
    /// stops if someone else pushed since then.
    Safe,
    /// It replaces whatever is there, commits someone else pushed since the last fetch too.
    /// They're fetched first, so the backup of what was replaced has them.
    Overwrite,
}

/// Push the checked-out branch, setting its upstream if it has none.
pub(in crate::actions) fn push(
    repo: &gix::Repository,
    git: &Git,
    force: Force,
    no_verify: bool,
    on_progress: &dyn Fn(Progress),
    extra: &mut Extra,
) -> Result<Said> {
    let branch = current_branch(repo)?;
    let forced = force != Force::No;
    let mut args = vec!["push".to_owned(), "--progress".to_owned()];
    if forced {
        args.push("--force-with-lease".into());
    }
    // Without the repository's pre-push hook, when it stopped the push.
    if no_verify {
        args.push("--no-verify".into());
    }
    // The remote branch's copy here, which a force push's lease is against.
    let mut tracking = None;
    let remote = match push_target(repo, &branch) {
        Some((remote, remote_branch)) => {
            if forced && let Some(leaf) = remote_branch.strip_prefix("refs/heads/") {
                let refspec = format!("+{remote_branch}:refs/remotes/{remote}/{leaf}");
                tracking = Some((format!("refs/remotes/{remote}/{leaf}"), refspec));
            }
            args.extend([remote.clone(), format!("HEAD:{remote_branch}")]);
            remote
        }
        None => {
            let remote = match push_remote(repo, &branch) {
                Some(remote) => remote,
                // Several remotes and none called origin: which one is chosen in the menu.
                None if repo.remote_names().len() > 1 => default_remote(repo).map_err(|_| {
                    Error::from(format!(
                        "{branch} has never been pushed, and there are several remotes. Choose \
                         one with Push to, in the menu next to Push."
                    ))
                })?,
                None => default_remote(repo)?,
            };
            args.extend(["--set-upstream".into(), remote.clone(), "HEAD".into()]);
            remote
        }
    };
    // Replacing whatever is there: what's there is fetched first, so the lease is against
    // it, and the backup keeps it.
    let fetch_remote_branch =
        |refspec: &str| git.run_progress(&["fetch", "--progress", &remote, refspec], on_progress);
    if force == Force::Overwrite
        && let Some((_, refspec)) = &tracking
    {
        fetch_remote_branch(refspec)?;
    }
    // What a force push replaces on the remote, to keep a backup of.
    let replaced = tracking
        .as_ref()
        .and_then(|(name, _)| ref_id(repo, name).map(|id| (name.clone(), id)));
    // The files the pushed commits change (the ones the remote doesn't have yet): after the
    // push, locks on them can be released.
    let pushed_files = files_not_on(git, &remote);
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = git.run_progress(&args, on_progress).map_err(|error| {
        // A safe force push stopped for commits someone else pushed: fetch them, so they
        // can be seen (and, if wanted, replaced too).
        if force == Force::Safe
            && error.to_string().contains("(stale info)")
            && let Some((_, refspec)) = &tracking
        {
            let _ = fetch_remote_branch(refspec);
        }
        crate::actions::hooks::explain(git, error, true)
    })?;
    extra.pushed_files = pushed_files;
    if let Some((tracking, id)) = replaced
        && ref_id(repo, "HEAD") != Some(id)
    {
        back_up(repo, git, &tracking, BackupEvent::ForcePushed, id);
    }
    extra.pull_request = links::pull_request_url(&output.messages);
    Ok(if forced {
        said!("done.forcePushedBranchToRemote", branch, remote)
    } else {
        said!("done.pushedBranchToRemote", branch, remote)
    })
}

/// Push a local branch, checked out or not, to `remote`. The remote it usually goes to
/// gets it as Push sends it; another one gets it by its own name, and the branch keeps
/// going where it went. A branch that tracks nothing yet starts tracking it there.
pub(in crate::actions) fn push_to(
    repo: &gix::Repository,
    git: &Git,
    branch: String,
    remote: String,
    no_verify: bool,
    on_progress: &dyn Fn(Progress),
    extra: &mut Extra,
) -> Result<Said> {
    require_ref(repo, &format!("refs/heads/{branch}"), &branch)?;
    let remote = known_remote(repo, &remote)?;
    let mut args = vec!["push".to_owned(), "--progress".to_owned()];
    if no_verify {
        args.push("--no-verify".into());
    }
    let target = match push_target(repo, &branch) {
        Some((usual, remote_branch)) if usual == remote => remote_branch,
        Some(_) => format!("refs/heads/{branch}"),
        None => {
            args.push("--set-upstream".into());
            format!("refs/heads/{branch}")
        }
    };
    args.extend([remote.clone(), format!("refs/heads/{branch}:{target}")]);
    // The checked-out branch's pushed files: after the push, locks on them can be released.
    let current = current_branch(repo).ok().as_deref() == Some(branch.as_str());
    let pushed_files = if current {
        files_not_on(git, &remote)
    } else {
        Vec::new()
    };
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = git
        .run_progress(&args, on_progress)
        .map_err(|error| crate::actions::hooks::explain(git, error, true))?;
    extra.pushed_files = pushed_files;
    extra.pull_request = links::pull_request_url(&output.messages);
    Ok(said!("done.pushedBranchToRemote", branch, remote))
}
