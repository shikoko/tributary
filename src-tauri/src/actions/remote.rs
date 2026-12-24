//! Fetching, pulling and pushing.

use super::Extra;
use super::validate::current_branch;
use crate::error::{Error, ErrorKind, Result};
use crate::git::{Git, Progress};
use crate::said::{Said, said};

mod pushing;
mod requests;
mod targets;
mod unseen;

pub(super) use pushing::{Force, push, push_to};
pub(super) use requests::{RequestToFetch, fetch_request};
use targets::in_words;
pub(super) use targets::{default_remote, push_target, set_push_remote};
pub use unseen::{UnseenCommit, UnseenCommits, unseen_commits};

/// Fetch from every remote. `background` fetches never show sign-in prompts. With
/// `update_others`, the local branches it left only behind their remote branches are brought
/// up to them (see [`super::update::update_others`]).
pub(super) fn fetch(
    repo: &gix::Repository,
    git: &Git,
    background: bool,
    update_others: bool,
    on_progress: &dyn Fn(Progress),
) -> Result<String> {
    // Its remotes, by name: "origin", or "origin and upstream" (this repository's only).
    let remotes: Vec<String> = repo
        .remote_names()
        .iter()
        .map(|name| name.to_string())
        .collect();
    if remotes.is_empty() {
        return Err(said!("failed.thisRepositoryHasNoRemotesToFetch").into());
    }
    let before = update_others.then(|| super::update::remote_tips(git));
    // Not --prune: a remote branch the remote no longer has is forgotten afterwards, unless
    // its work is nowhere else here (see remembered::tidy_gone).
    let set_aside = if background {
        // Nobody asked for this fetch, so never pop up a sign-in window for it.
        let git = git.in_background();
        git.run_with_env(
            &["fetch", "--all", "--no-prune", "--quiet"],
            &crate::git::QUIET,
        )?;
        super::remembered::tidy_gone(&git, &remotes)
    } else {
        git.run_progress(&["fetch", "--all", "--no-prune", "--progress"], on_progress)?;
        super::remembered::tidy_gone(git, &remotes)
    };
    let updated = before
        .map(|before| super::update::update_others(git, &before))
        .unwrap_or_default();
    Ok(format!(
        "Fetched from {}{}{updated}",
        in_words(&remotes),
        set_aside_words(set_aside)
    ))
}

/// What a fetch adds to its message when it set branches aside: they're asked about next.
fn set_aside_words(set_aside: super::remembered::SetAside) -> String {
    let moved = match set_aside.moved {
        0 => String::new(),
        1 => ". The remote's new address doesn't have a branch the old one had".into(),
        count => {
            format!(". The remote's new address doesn't have {count} branches the old one had")
        }
    };
    let work = match set_aside.work {
        0 => String::new(),
        1 => ". A branch the remote no longer has holds work found nowhere else here".into(),
        count => {
            format!(". {count} branches the remote no longer has hold work found nowhere else here")
        }
    };
    format!("{moved}{work}")
}

/// Pull into the checked-out branch.
pub(super) fn pull(
    repo: &gix::Repository,
    git: &Git,
    on_progress: &dyn Fn(Progress),
) -> Result<Said> {
    pull_with(repo, git, on_progress, false)
}

/// Pull the checked-out branch: with `rebase`, putting its own commits on top of what
/// arrived, whatever git's settings say.
fn pull_with(
    repo: &gix::Repository,
    git: &Git,
    on_progress: &dyn Fn(Progress),
    rebase: bool,
) -> Result<Said> {
    let branch = current_branch(repo)?;
    // `--no-edit`: never wait for a merge message in an editor nobody can see.
    let mut args = vec!["pull", "--no-edit", "--progress"];
    // Without a merge-or-rebase preference, git refuses to pull a branch that has
    // diverged from its upstream. Merge then, like `git pull` used to by default.
    let config = repo.config_snapshot();
    let has_preference = [
        "pull.rebase".to_owned(),
        "pull.ff".to_owned(),
        format!("branch.{branch}.rebase"),
    ]
    .iter()
    .any(|key| config.string(key.as_str()).is_some());
    if rebase {
        args.push("--rebase");
    } else if !has_preference {
        args.push("--no-rebase");
    }
    // git fills in each Git LFS file as it checks it out, and LFS downloads each then, one
    // request a file. So fetch first, download the Git LFS files the pull brings all
    // together, then pull: its checkout finds them here (and its fetch has nothing to do).
    let before = git
        .run(&["rev-parse", "--verify", "--quiet", "HEAD"])
        .ok()
        .map(|id| id.trim().to_owned());
    let common = repo.common_dir().to_owned();
    if let Some(before) = &before
        && git.run(&["lfs", "version"]).is_ok()
    {
        git.run_progress(&["fetch", "--progress"], on_progress)?;
        super::lfs_count::prefetch(
            git,
            &common,
            &format!("{before}...@{{upstream}}"),
            "@{upstream}",
            on_progress,
        )?;
    }
    // Whatever's still to download then, one at a time, is at least counted.
    let expected = |seen: &std::collections::HashSet<String>| {
        let before = before.as_deref()?;
        super::lfs_count::lfs_downloads(
            git,
            &common,
            &format!("{before}...@{{upstream}}"),
            "@{upstream}",
            seen,
        )
    };
    git.run_progress_counting(&args, &[], on_progress, &expected)?;
    Ok(said!("done.pulledBranch", branch))
}

/// Fetch latest: fetch, then bring the checked-out branch up to date only when that's a
/// fast-forward. It never merges, so it can't conflict: a branch with commits of its own is
/// left as it is, and git refuses (changing nothing) when uncommitted changes are in the
/// way. The Git LFS files it brings are downloaded together first, as for a pull.
///
/// With `update_others`, the other local branches it left only behind their remote branches
/// are brought up to them too (see [`super::update::update_others`]).
pub(super) fn fetch_latest(
    repo: &gix::Repository,
    git: &Git,
    update_others: bool,
    on_progress: &dyn Fn(Progress),
    extra: &mut Extra,
) -> Result<String> {
    let branch = current_branch(repo)?;
    let remotes: Vec<String> = repo
        .remote_names()
        .iter()
        .map(|name| name.to_string())
        .collect();
    let before = update_others.then(|| super::update::remote_tips(git));
    // As a fetch does: see fetch.
    git.run_progress(&["fetch", "--all", "--no-prune", "--progress"], on_progress)?;
    super::remembered::tidy_gone(git, &remotes);
    // The checked-out branch is left to what follows: update_others skips it.
    let updated = before
        .map(|before| super::update::update_others(git, &before))
        .unwrap_or_default();
    // With others brought up to date too, the message says more than the phrase.
    let said = bring_up_to_date(repo, git, &branch, on_progress)?;
    Ok(extra.say(said) + &updated)
}

/// The rest of [`fetch_latest`]: bring the checked-out `branch` up to date after fetching,
/// when that's a fast-forward.
fn bring_up_to_date(
    repo: &gix::Repository,
    git: &Git,
    branch: &str,
    on_progress: &dyn Fn(Progress),
) -> Result<Said> {
    if git
        .run(&["rev-parse", "--verify", "--quiet", "@{upstream}"])
        .is_err()
    {
        return Ok(said!("done.fetchedBranchIsntOnARemote", branch));
    }
    let counts = git.run(&["rev-list", "--left-right", "--count", "HEAD...@{upstream}"])?;
    let (ahead, behind) = parse_counts(&counts);
    if behind == 0 {
        return Ok(said!("done.fetchedBranchIsUpToDate", branch));
    }
    if ahead > 0 {
        return Ok(said!("done.fetchedBranchHasCommitsOfItsOwn", branch));
    }
    let common = repo.common_dir().to_owned();
    let before = git
        .run(&["rev-parse", "--verify", "--quiet", "HEAD"])
        .ok()
        .map(|id| id.trim().to_owned());
    if let Some(before) = &before
        && git.run(&["lfs", "version"]).is_ok()
    {
        super::lfs_count::prefetch(
            git,
            &common,
            &format!("{before}...@{{upstream}}"),
            "@{upstream}",
            on_progress,
        )?;
    }
    let expected = |seen: &std::collections::HashSet<String>| {
        let before = before.as_deref()?;
        super::lfs_count::lfs_downloads(
            git,
            &common,
            &format!("{before}...@{{upstream}}"),
            "@{upstream}",
            seen,
        )
    };
    git.run_progress_counting(
        &["merge", "--ff-only", "--progress", "@{upstream}"],
        &[],
        on_progress,
        &expected,
    )?;
    Ok(said!("done.broughtBranchUpToDate", branch))
}

/// Sync the checked-out branch with its remote branch: fetch, pull when the remote branch has
/// commits this one hasn't, then push when this one has commits it hasn't. A pull that stops
/// for conflicts stops it, before anything is pushed. A branch rewritten since it was pushed
/// isn't pulled, which would bring back the old versions of its commits: it stops, with
/// [`ErrorKind::Rewritten`], for a force push to be asked for instead. A branch with no remote branch
/// yet is pushed, setting it.
pub(super) fn sync(
    repo: &gix::Repository,
    git: &Git,
    on_progress: &dyn Fn(Progress),
    extra: &mut Extra,
) -> Result<Said> {
    let branch = current_branch(repo)?;
    if git
        .run(&["rev-parse", "--verify", "--quiet", "@{upstream}"])
        .is_err()
    {
        return push(repo, git, Force::No, false, on_progress, extra);
    }
    let upstream = git
        .run(&["rev-parse", "--abbrev-ref", "@{upstream}"])?
        .trim()
        .to_owned();
    git.run_progress(&["fetch", "--progress"], on_progress)?;
    let counts = || -> Result<(u32, u32)> {
        Ok(parse_counts(&git.run(&[
            "rev-list",
            "--left-right",
            "--count",
            "HEAD...@{upstream}",
        ])?))
    };
    let (_, behind) = counts()?;
    if behind > 0 {
        if rewritten(git, &branch) {
            return Err(Error::known(
                ErrorKind::Rewritten,
                format!(
                    "{upstream} has older versions of {branch}'s commits (it was amended or \
                     rebased since it was pushed), so pulling would bring them back. Push it \
                     with force instead, to replace them."
                ),
            ));
        }
        // git set to only fast-forward (`pull.ff = only`), and nothing said about rebasing,
        // refuses to pull a branch with commits of its own, which is what syncing is for.
        // Rather than a merge commit, which that setting is there to avoid, its own commits
        // go on top of what arrived: they're only here, so nobody else has them yet.
        let config = repo.config_snapshot();
        let ff_only = config
            .string("pull.ff")
            .is_some_and(|value| value == "only");
        let says_rebase = config.string("pull.rebase").is_some()
            || config
                .string(format!("branch.{branch}.rebase").as_str())
                .is_some();
        pull_with(repo, git, on_progress, ff_only && !says_rebase)?;
    }
    let (ahead, _) = counts()?;
    if ahead > 0 {
        push(repo, git, Force::No, false, on_progress, extra)?;
    }
    let commits = |n: u32| said!("count.commit", count = n);
    Ok(match (behind, ahead) {
        (0, 0) => said!("done.branchWasAlreadyInSyncWithUpstream", branch, upstream),
        (0, _) => said!(
            "done.syncedBranchPushedCommits",
            branch,
            commits = commits(ahead)
        ),
        (_, 0) => said!(
            "done.syncedBranchPulledCommits",
            branch,
            commits = commits(behind)
        ),
        _ => said!(
            "done.syncedBranchPulledThenPushed",
            branch,
            pulled = commits(behind),
            pushed = commits(ahead)
        ),
    })
}

/// Whether any commit that's only on `branch`'s remote branch was once `branch` itself: it
/// was amended or rebased after being pushed. Its reflog remembers every commit it was.
fn rewritten(git: &Git, branch: &str) -> bool {
    let reflog = git
        .run(&[
            "reflog",
            "show",
            "--format=%H",
            &format!("refs/heads/{branch}"),
            "--",
        ])
        .unwrap_or_default();
    let was: std::collections::HashSet<&str> = reflog.lines().map(str::trim).collect();
    git.run(&["rev-list", "HEAD..@{upstream}"])
        .unwrap_or_default()
        .lines()
        .any(|id| was.contains(id.trim()))
}

/// `git rev-list --left-right --count` → (ahead, behind).
fn parse_counts(text: &str) -> (u32, u32) {
    let mut numbers = text
        .split_whitespace()
        .map(|part| part.parse::<u32>().unwrap_or(0));
    (numbers.next().unwrap_or(0), numbers.next().unwrap_or(0))
}

#[cfg(test)]
mod tests;
