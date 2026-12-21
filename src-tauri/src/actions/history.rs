//! Merging, rebasing, cherry-picking and reverting, including interactive rebases.

use super::backups::back_up_rewrite;
use super::stacks::{and_moved, branch_tips, moved_along, updates_refs};
use super::support::{is_merge, ref_id, short};
use super::validate::{commit_id, commit_ids, current_branch, revision_name};
use super::{Extra, MergeMode};
use crate::error::Result;
use crate::git::Git;
use crate::said::{Said, said};

mod editing;
mod put_aside;
mod rewriting;
mod todo;

pub(super) use editing::{edit_contents, save_edited_commit};
pub(super) use put_aside::{clashed, put_aside_ids, put_back_when_done};
pub(super) use rewriting::{edit_message, fixup_into, interactive_rebase, squash_commits};

/// Merge a branch, tag or commit into the checked-out branch.
pub(super) fn merge(
    repo: &gix::Repository,
    git: &Git,
    target: String,
    mode: MergeMode,
) -> Result<Said> {
    let branch = current_branch(repo)?;
    let target = revision_name(repo, &target)?;
    let shown = short(&target).to_owned();
    match mode {
        MergeMode::Default => {
            git.run(&["merge", "--no-edit", &target])?;
            Ok(said!("done.mergedTargetIntoBranch", target = shown, branch))
        }
        MergeMode::NoFastForward => {
            git.run(&["merge", "--no-edit", "--no-ff", &target])?;
            Ok(said!(
                "done.mergedTargetIntoBranchWithAMergeCommit",
                target = shown,
                branch
            ))
        }
        MergeMode::Squash => {
            // The summaries of the commits being squashed, for the message.
            let range = format!("HEAD..{target}");
            let summaries = git
                .run(&["log", "--format=%s", "--reverse", &range])
                .unwrap_or_default();
            git.run(&["merge", "--squash", "--quiet", &target])?;
            let mut message = format!("Squash merge {}\n\n", short(&target));
            for summary in summaries.lines().filter(|line| !line.trim().is_empty()) {
                message.push_str(&format!("- {summary}\n"));
            }
            // git commit offers this message (git status and the commit box show it).
            let _ = std::fs::write(repo.git_dir().join("SQUASH_MSG"), message);
            Ok(said!(
                "done.squashedTargetIntoBranchsStagedChanges",
                target = shown,
                branch
            ))
        }
    }
}

/// Rebase the checked-out branch onto a branch, tag or commit.
pub(super) fn rebase(repo: &gix::Repository, git: &Git, onto: String) -> Result<String> {
    let branch = current_branch(repo)?;
    let onto = revision_name(repo, &onto)?;
    let before = ref_id(repo, &format!("refs/heads/{branch}"));
    // Branches built on its commits (stacked on it) move along.
    let tips = branch_tips(git);
    let mut args = vec!["rebase"];
    if updates_refs(git) {
        args.push("--update-refs");
    }
    args.push(&onto);
    let result = git.run(&args);
    back_up_rewrite(repo, git, &branch, before);
    let moved = moved_along(repo, git, &branch, &tips);
    result?;
    Ok(format!(
        "Rebased {branch} onto {}{}",
        short(&onto),
        and_moved(&moved)
    ))
}

/// Apply the changes of a commit on top of the checked-out branch.
pub(super) fn cherry_pick(repo: &gix::Repository, git: &Git, id: String) -> Result<Said> {
    let id = commit_id(repo, &id)?;
    let branch = current_branch(repo).unwrap_or_else(|_| "HEAD".into());
    let mut args = vec!["cherry-pick".to_owned()];
    // A merge commit needs to know which parent its changes are relative to.
    if is_merge(repo, id) {
        args.extend(["-m".into(), "1".into()]);
    }
    args.push(id.to_string());
    git.run(&args.iter().map(String::as_str).collect::<Vec<_>>())?;
    Ok(said!(
        "done.cherryPickedIdOntoBranch",
        id = id.to_hex_with_len(7).to_string(),
        branch
    ))
}

/// Cherry-pick commit `id` onto `branch`, dropped on its label. The checked-out branch gets
/// the usual cherry-pick. Another is left where it is, files and all: the new commit is made
/// without touching them (`git merge-tree --write-tree --merge-base`, git 2.40 and later),
/// with the picked commit's author, date and message, and `branch` moves onto it. When that
/// would conflict it stops, changing nothing, for `branch` to be checked out and the
/// conflicts resolved there. The new commit's id goes in `extra.backup`, to undo it with
/// [`super::Action::DropTip`].
pub(super) fn cherry_pick_onto(
    repo: &gix::Repository,
    git: &Git,
    id: String,
    branch: String,
    extra: &mut Extra,
) -> Result<Said> {
    if current_branch(repo).ok().as_deref() == Some(branch.as_str()) {
        return cherry_pick(repo, git, id);
    }
    let id = commit_id(repo, &id)?;
    let short_id = id.to_hex_with_len(7).to_string();
    let full = format!("refs/heads/{branch}");
    let tip = ref_id(repo, &full).ok_or_else(|| format!("There's no branch called {branch}."))?;
    let (id_hex, tip_hex) = (id.to_string(), tip.to_string());
    if git
        .run(&["merge-base", "--is-ancestor", &id_hex, &tip_hex])
        .is_ok()
    {
        return Err(format!("{branch} already has {short_id}.").into());
    }
    let new = match pick_onto(git, &tip_hex, &id_hex)? {
        Picked::New(new) => new,
        Picked::Conflicts => {
            return Err(format!(
                "{short_id} conflicts with {branch}: check out {branch} to cherry-pick it there, \
                 and resolve the conflicts."
            )
            .into());
        }
        Picked::Nothing => {
            return Err(format!("{branch} already has {short_id}'s changes.").into());
        }
        Picked::OldGit => {
            return Err(format!(
                "This needs git 2.40 or later: check out {branch} to cherry-pick {short_id} there."
            )
            .into());
        }
    };
    // Only if it's still where it was.
    let reason = format!("cherry-pick {short_id} onto {branch}");
    git.run(&["update-ref", "-m", &reason, &full, &new, &tip_hex])?;
    extra.backup = Some(new);
    Ok(said!(
        "done.cherryPickedIdOntoBranch",
        id = short_id,
        branch
    ))
}

/// What [`pick_onto`] made.
pub(super) enum Picked {
    /// The new commit's id.
    New(String),
    /// Its changes clash with what's there.
    Conflicts,
    /// What's there has its changes already.
    Nothing,
    /// git is older than 2.40, which `merge-tree --write-tree --merge-base` needs.
    OldGit,
}

/// Cherry-pick commit `id` onto commit `tip` without a working tree: the new commit, with
/// `id`'s author, message and changes, whose parent is `tip`. No branch moves.
pub(super) fn pick_onto(git: &Git, tip: &str, id: &str) -> Result<Picked> {
    let parent = git
        .run(&["rev-parse", "--verify", "--quiet", &format!("{id}^1")])
        .map_err(|_| "A repository's first commit can't be cherry-picked onto a branch.")?
        .trim()
        .to_owned();
    let base = format!("--merge-base={parent}");
    let (code, output) = git.run_status(&[
        "merge-tree",
        "--write-tree",
        "--no-messages",
        &base,
        tip,
        id,
    ])?;
    match code {
        Some(0) => {}
        Some(1) => return Ok(Picked::Conflicts),
        _ => return Ok(Picked::OldGit),
    }
    let tree = output.lines().next().unwrap_or_default().trim().to_owned();
    // Nothing to add: the branch has these changes already (picked before, say).
    if git.run(&["rev-parse", &format!("{tip}^{{tree}}")])?.trim() == tree {
        return Ok(Picked::Nothing);
    }
    let who = git.run(&["log", "-1", "--format=%an%x00%ae%x00%ad", "--date=raw", id])?;
    let mut who = who.trim_end_matches('\n').split('\0');
    let (name, email, date) = (
        who.next().unwrap_or_default(),
        who.next().unwrap_or_default(),
        who.next().unwrap_or_default(),
    );
    let message = git.run(&["log", "-1", "--format=%B", id])?;
    let new = git
        .run_with_env(
            &["commit-tree", &tree, "-p", tip, "-m", message.trim_end()],
            &[
                ("GIT_AUTHOR_NAME", name),
                ("GIT_AUTHOR_EMAIL", email),
                ("GIT_AUTHOR_DATE", date),
            ],
        )?
        .trim()
        .to_owned();
    Ok(Picked::New(new))
}

/// Undo [`cherry_pick_onto`] onto a branch that isn't checked out: move `branch` back off its
/// tip `id`, onto `id`'s parent, when it's still there and still not checked out.
pub(super) fn drop_tip(
    repo: &gix::Repository,
    git: &Git,
    branch: String,
    id: String,
) -> Result<Said> {
    if current_branch(repo).ok().as_deref() == Some(branch.as_str()) {
        return Err(format!("{branch} is checked out now, so it's left as it is.").into());
    }
    let id = commit_id(repo, &id)?;
    let full = format!("refs/heads/{branch}");
    if ref_id(repo, &full) != Some(id) {
        return Err(format!("{branch} has moved on since, so it's left as it is.").into());
    }
    let id_hex = id.to_string();
    let parent = git
        .run(&["rev-parse", "--verify", "--quiet", &format!("{id_hex}^1")])?
        .trim()
        .to_owned();
    git.run(&[
        "update-ref",
        "-m",
        "undo a cherry-pick",
        &full,
        &parent,
        &id_hex,
    ])?;
    Ok(said!(
        "done.tookIdBackOffBranch",
        id = id.to_hex_with_len(7).to_string(),
        branch
    ))
}

/// Make a new commit that undoes a commit.
pub(super) fn revert(repo: &gix::Repository, git: &Git, id: String) -> Result<Said> {
    let id = commit_id(repo, &id)?;
    let mut args = vec!["revert".to_owned(), "--no-edit".to_owned()];
    if is_merge(repo, id) {
        args.extend(["-m".into(), "1".into()]);
    }
    args.push(id.to_string());
    git.run(&args.iter().map(String::as_str).collect::<Vec<_>>())?;
    Ok(said!(
        "done.revertedId",
        id = id.to_hex_with_len(7).to_string()
    ))
}

/// Cherry-pick several commits, in the order given (oldest first).
pub(super) fn cherry_pick_many(
    repo: &gix::Repository,
    git: &Git,
    ids: Vec<String>,
) -> Result<Said> {
    let ids = commit_ids(repo, &ids)?;
    if ids.iter().any(|&id| is_merge(repo, id)) {
        return Err("Merge commits can only be cherry-picked one at a time.".into());
    }
    let branch = current_branch(repo).unwrap_or_else(|_| "HEAD".into());
    let mut args = vec!["cherry-pick".to_owned()];
    args.extend(ids.iter().map(ToString::to_string));
    git.run(&args.iter().map(String::as_str).collect::<Vec<_>>())?;
    Ok(said!(
        "done.cherryPickedCommitsOntoBranch",
        commits = said!("count.commit", count = ids.len()),
        branch
    ))
}

/// Revert several commits, in the order given (newest first).
pub(super) fn revert_many(repo: &gix::Repository, git: &Git, ids: Vec<String>) -> Result<Said> {
    let ids = commit_ids(repo, &ids)?;
    if ids.iter().any(|&id| is_merge(repo, id)) {
        return Err("Merge commits can only be reverted one at a time.".into());
    }
    let mut args = vec!["revert".to_owned(), "--no-edit".to_owned()];
    args.extend(ids.iter().map(ToString::to_string));
    git.run(&args.iter().map(String::as_str).collect::<Vec<_>>())?;
    Ok(said!(
        "done.revertedCommits",
        commits = said!("count.commit", count = ids.len())
    ))
}
