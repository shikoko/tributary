//! Staging, committing, discarding and ignoring changes in the working tree.

use std::collections::HashSet;
use std::path::Path;

use super::Extra;
use super::backups::{DISCARDED, back_up_rewrite, forget_old_discards};
use super::stash::stash_top;
use super::support::{LITERAL, describe_files, in_batches, now_millis, ref_id};
use super::validate::{check_file_paths, check_paths, check_patterns, commit_id, current_branch};
use crate::error::{Error, Result};
use crate::git::Git;
use crate::repo::{FileChange, has_unfixed_conflicts, operation_under_way, worktree_status};
use crate::said::{Said, said};

/// Stage files (`git add`).
pub(super) fn stage(git: &Git, paths: Vec<String>) -> Result<Said> {
    let paths = check_paths(&paths)?;
    // A few thousand at once (a filtered list) would be too long for one command line.
    for batch in in_batches(&paths) {
        let mut args = vec!["add", "--"];
        args.extend(batch);
        git.run_with_env(&args, &LITERAL)?;
    }
    Ok(said!(
        "done.stagedFiles",
        files = said!("count.file", count = paths.len())
    ))
}

/// Unstage files, keeping their changes in the working tree.
pub(super) fn unstage(repo: &gix::Repository, git: &Git, paths: Vec<String>) -> Result<Said> {
    let paths = check_paths(&paths)?;
    let command: &[&str] = if repo.head_id().is_ok() {
        &["restore", "--staged", "--"]
    } else {
        // Nothing is committed yet, so there's no HEAD to restore from.
        &["rm", "--cached", "--quiet", "-r", "--"]
    };
    for batch in in_batches(&paths) {
        let mut args = command.to_vec();
        args.extend(batch);
        git.run_with_env(&args, &LITERAL)?;
    }
    Ok(said!(
        "done.unstagedFiles",
        files = said!("count.file", count = paths.len())
    ))
}

/// Stage every change, including untracked files. While a commit is being edited,
/// submodules only as they were before aren't staged
/// ([`crate::repo::submodules_as_before_editing`]).
///
/// Files with conflicts still in them aren't staged either: that would mark them as fixed.
pub(super) fn stage_all(repo: &gix::Repository, git: &Git) -> Result<Said> {
    if has_unfixed_conflicts(repo) {
        let changes = worktree_status(repo).unwrap_or_default();
        // One with no conflicts left in its text was fixed in an editor.
        let unfixed: HashSet<&str> = changes
            .conflicts
            .iter()
            .filter(|file| file.fixed.is_none() && file.conflicts != Some(0))
            .map(|file| file.path.as_str())
            .collect();
        let paths = paths_without(&changes.unstaged, &unfixed);
        if paths.is_empty() {
            return Ok(said!("done.stagedAllChanges"));
        }
        return stage(git, paths);
    }
    let left = crate::repo::submodules_as_before_editing(repo);
    let excluded: Vec<String> = left
        .iter()
        .map(|path| format!(":(exclude,literal){path}"))
        .collect();
    let mut args = vec!["add", "--all"];
    if !excluded.is_empty() {
        args.extend(["--", "."]);
        args.extend(excluded.iter().map(String::as_str));
    }
    git.run(&args)?;
    Ok(said!("done.stagedAllChanges"))
}

/// Unstage everything.
///
/// `git reset` also gives up a merge (or the like) that's under way, and forgets which files
/// had conflicts. So during one, only the staged files are unstaged, without those that had
/// conflicts: they're fixed, or still to fix.
pub(super) fn unstage_all(repo: &gix::Repository, git: &Git) -> Result<Said> {
    if operation_under_way(repo) || has_unfixed_conflicts(repo) {
        let changes = worktree_status(repo).unwrap_or_default();
        let conflicted = changes
            .conflicts
            .iter()
            .map(|file| file.path.as_str())
            .collect();
        let paths = paths_without(&changes.staged, &conflicted);
        if paths.is_empty() {
            return Ok(said!("done.unstagedAllChanges"));
        }
        return unstage(repo, git, paths);
    }
    if repo.head_id().is_ok() {
        git.run(&["reset", "--quiet"])?;
    } else {
        git.run(&["rm", "--cached", "--quiet", "-r", "."])?;
    }
    Ok(said!("done.unstagedAllChanges"))
}

/// The paths of `files`, without those in `left_out`. A renamed file has its old path too, as
/// both are staged or unstaged together.
fn paths_without(files: &[FileChange], left_out: &HashSet<&str>) -> Vec<String> {
    files
        .iter()
        .filter(|file| !left_out.contains(file.path.as_str()))
        .flat_map(|file| file.old_path.iter().chain([&file.path]))
        .cloned()
        .collect()
}

/// Commit the staged changes, or amend the last commit.
///
/// Amending keeps a backup of where the branch was, as editing the newest commit's message
/// does: the commit it replaces may already be on a remote.
pub(super) fn commit(
    repo: &gix::Repository,
    git: &Git,
    message: String,
    amend: bool,
    no_verify: bool,
) -> Result<Said> {
    let message = message.trim();
    if message.is_empty() {
        return Err(said!("failed.writeACommitMessageFirst").into());
    }
    let mut args = vec!["commit", "--quiet", "--cleanup=strip", "--message", message];
    if amend {
        args.push("--amend");
    }
    // Without the repository's pre-commit and commit-msg hooks, when they stopped it.
    if no_verify {
        args.push("--no-verify");
    }
    let branch = amend.then(|| current_branch(repo).ok()).flatten();
    let before = branch
        .as_ref()
        .and_then(|branch| ref_id(repo, &format!("refs/heads/{branch}")));
    git.run(&args)
        .map_err(|error| super::hooks::explain(git, error, false))?;
    if let Some(branch) = branch {
        back_up_rewrite(repo, git, &branch, before);
    }
    let id = git.run(&["rev-parse", "--short", "HEAD"])?;
    let summary = message.lines().next().unwrap_or_default();
    let id = id.trim();
    Ok(if amend {
        said!("done.amendedIdSummary", id, summary)
    } else {
        said!("done.committedIdSummary", id, summary)
    })
}

/// The remote branch that already has commit `id`, if one does: the checked-out branch's
/// upstream when it has it, or else the first other one by name (`origin/HEAD` aside).
/// Amending a commit a remote has means force pushing it afterwards.
pub fn pushed_to(path: &Path, id: &str) -> Result<Option<String>> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let folder = repo.workdir().unwrap_or_else(|| repo.git_dir()).to_owned();
    let git = Git::find(folder)?.in_background();
    let id = commit_id(&repo, id)?.to_string();
    let containing = git.run(&[
        "for-each-ref",
        "--contains",
        &id,
        "--format=%(refname)",
        "refs/remotes/",
    ])?;
    let remotes: Vec<&str> = containing
        .lines()
        .filter_map(|line| line.trim().strip_prefix("refs/remotes/"))
        .filter(|name| !name.is_empty() && !name.ends_with("/HEAD"))
        .collect();
    let upstream = git
        .run(&["rev-parse", "--symbolic-full-name", "@{upstream}"])
        .ok()
        .and_then(|name| name.trim().strip_prefix("refs/remotes/").map(str::to_owned));
    Ok(upstream
        .filter(|upstream| remotes.contains(&upstream.as_str()))
        .or_else(|| remotes.first().map(|name| (*name).to_owned())))
}

/// Throw away the changes to files (untracked ones are deleted). What they were is
/// kept for [`BACKUP_DAYS`] days, to undo with [`Action::RestoreDiscarded`].
pub(super) fn discard_files(
    repo: &gix::Repository,
    git: &Git,
    paths: Vec<String>,
    extra: &mut Extra,
) -> Result<String> {
    let paths = check_file_paths(&paths)?;
    stash_away(repo, git, &paths, extra)?;
    Ok(format!(
        "Discarded the changes to {}",
        describe_files(&paths)
    ))
}

/// Throw away every uncommitted change: new files are deleted too (ignored ones stay).
/// What they were is kept for [`BACKUP_DAYS`] days, to undo with
/// [`Action::RestoreDiscarded`].
pub(super) fn discard_all(repo: &gix::Repository, git: &Git, extra: &mut Extra) -> Result<Said> {
    stash_away(repo, git, &[], extra)?;
    Ok(said!("done.discardedAllUncommittedChanges"))
}

/// Take the changes to `paths` (all of them when there are none) out of the working tree,
/// untracked files too, and keep them under [`DISCARDED`] for undo (in `extra.backup`).
fn stash_away(repo: &gix::Repository, git: &Git, paths: &[&str], extra: &mut Extra) -> Result<()> {
    // Hundreds of files at once would be too long for one command line on Windows, so they
    // go in batches, each kept on its own.
    let batches: Vec<&[&str]> = if paths.is_empty() {
        vec![&[]]
    } else {
        in_batches(paths).collect()
    };
    let reference = format!("{DISCARDED}{}", now_millis());
    let mut kept = 0;
    for batch in batches {
        match stash_batch_away(git, batch, &kept_part(&reference, kept)) {
            Ok(true) => kept += 1,
            Ok(false) => {}
            Err(error) => {
                // All or nothing: the batches before it go back.
                let _ = put_back(repo, git, &reference);
                return Err(error);
            }
        }
    }
    if kept == 0 {
        return Err(said!("failed.thereWereNoChangesToDiscard").into());
    }
    forget_old_discards(repo, git);
    extra.backup = Some(reference);
    Ok(())
}

/// Take the changes to `paths` (all of them when there are none) away, and keep them at
/// `reference`. False when they have none.
fn stash_batch_away(git: &Git, paths: &[&str], reference: &str) -> Result<bool> {
    let before = stash_top(git);
    // A stash keeps the changes (untracked files too) and removes them in one go.
    let mut args = vec![
        "stash",
        "push",
        "--quiet",
        "--include-untracked",
        "--message",
        "Tributary: discarded changes",
    ];
    if paths.is_empty() {
        // Not with literal pathspecs: then git's own ":/" (the whole working tree), which it
        // cleans the untracked files from, would match nothing.
        git.run(&args)?;
    } else {
        args.push("--");
        args.extend(paths);
        git.run_with_env(&args, &LITERAL)?;
    }
    let Some(stash) = stash_top(git).filter(|top| Some(top) != before.as_ref()) else {
        return Ok(false);
    };
    // Keep it out of the stash list, where it would only be in the way.
    git.run(&["update-ref", reference, stash.trim()])?;
    git.run(&["stash", "drop", "--quiet"])?;
    Ok(true)
}

/// Where the `part`th batch of changes discarded together is kept: the first at `reference`
/// itself, the others beside it.
fn kept_part(reference: &str, part: usize) -> String {
    match part {
        0 => reference.to_owned(),
        _ => format!("{reference}.{part}"),
    }
}

/// Put back changes thrown away by [`Action::DiscardFiles`].
pub(super) fn restore_discarded(
    repo: &gix::Repository,
    git: &Git,
    reference: String,
) -> Result<Said> {
    if !reference.starts_with(DISCARDED) || ref_id(repo, &reference).is_none() {
        return Err(said!("failed.thoseChangesArentKeptAnyMore").into());
    }
    put_back(repo, git, &reference)?;
    Ok(said!("done.putTheDiscardedChangesBack"))
}

/// Put back every batch of changes kept at `reference`, the last one first: when one can't be,
/// `reference` is still there to try again with.
fn put_back(repo: &gix::Repository, git: &Git, reference: &str) -> Result<()> {
    let parts: Vec<String> = (0..)
        .map(|part| kept_part(reference, part))
        .take_while(|part| ref_id(repo, part).is_some())
        .collect();
    for part in parts.iter().rev() {
        match git.run(&["stash", "apply", "--quiet", "--index", part]) {
            Err(error)
                if error.to_string().contains("--index") || error.to_string().contains("index") =>
            {
                git.run(&["stash", "apply", "--quiet", part])?;
            }
            result => {
                result?;
            }
        }
        git.run(&["update-ref", "-d", part])?;
    }
    Ok(())
}

/// Add patterns (like `*.log` or `Saved/`) to the repository's `.gitignore`.
pub(super) fn ignore_paths(git: &Git, patterns: Vec<String>) -> Result<String> {
    let patterns = check_patterns(&patterns)?;
    let file = git.workdir().join(".gitignore");
    let mut text = std::fs::read_to_string(&file).unwrap_or_default();
    let existing: Vec<String> = text.lines().map(|line| line.trim().to_owned()).collect();
    let new: Vec<&str> = patterns
        .iter()
        .copied()
        .filter(|pattern| !existing.iter().any(|line| line == pattern))
        .collect();
    if !new.is_empty() {
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        for pattern in &new {
            text.push_str(pattern);
            text.push('\n');
        }
        std::fs::write(&file, text).map_err(|e| format!("Couldn't write .gitignore: {e}"))?;
    }
    Ok(format!("Ignoring {}", patterns.join(", ")))
}

/// Take patterns out of `.gitignore` again (undo).
pub(super) fn unignore_paths(git: &Git, patterns: Vec<String>) -> Result<String> {
    let patterns = check_patterns(&patterns)?;
    let file = git.workdir().join(".gitignore");
    let text = std::fs::read_to_string(&file).unwrap_or_default();
    let mut lines: Vec<&str> = text.lines().collect();
    for pattern in &patterns {
        // The last time it's listed: the one that was just added.
        if let Some(index) = lines.iter().rposition(|line| line.trim() == *pattern) {
            lines.remove(index);
        }
    }
    if lines.iter().all(|line| line.trim().is_empty()) {
        let _ = std::fs::remove_file(&file);
    } else {
        let mut text = lines.join("\n");
        text.push('\n');
        std::fs::write(&file, text).map_err(|e| format!("Couldn't write .gitignore: {e}"))?;
    }
    Ok(format!("No longer ignoring {}", patterns.join(", ")))
}
