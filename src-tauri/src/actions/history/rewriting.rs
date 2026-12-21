//! Rewriting the checked-out branch's commits: an interactive rebase, folding staged changes
//! into a commit, a new message for one, and squashing several into one (see `history`).

use super::todo::rewrite;
use crate::actions::backups::back_up_rewrite;
use crate::actions::stacks::{and_moved, branch_tips, moved_along, updates_refs};
use crate::actions::support::{count, is_merge, ref_id};
use crate::actions::validate::{commit_id, commit_ids, current_branch};
use crate::actions::{Extra, RebaseStep, StepAction};
use crate::error::Result;
use crate::git::Git;

/// Rewrite the commits after `onto` on the checked-out branch: reorder, reword,
/// squash, fix up or drop them. `steps` lists every one of those commits, oldest first.
pub(in crate::actions) fn interactive_rebase(
    repo: &gix::Repository,
    git: &Git,
    onto: String,
    steps: Vec<RebaseStep>,
) -> Result<String> {
    let branch = current_branch(repo).ok();
    let before = branch
        .as_ref()
        .and_then(|branch| ref_id(repo, &format!("refs/heads/{branch}")));
    let tips = branch_tips(git);
    let result = rewrite(repo, git, Some(&onto), &steps, false, None);
    let Some(branch) = branch else {
        return result;
    };
    back_up_rewrite(repo, git, &branch, before);
    let moved = moved_along(repo, git, &branch, &tips);
    result.map(|message| format!("{message}{}", and_moved(&moved)))
}

/// Fold the staged changes into commit `id` of the checked-out branch. Unstaged changes
/// are put aside while the commits after it are rewritten, and put back after.
pub(in crate::actions) fn fixup_into(
    repo: &gix::Repository,
    git: &Git,
    id: String,
) -> Result<String> {
    let branch = current_branch(repo)?;
    let id = commit_id(repo, &id)?;
    let target = id.to_string();
    let short_id = id.to_hex_with_len(7).to_string();
    if git
        .run(&["merge-base", "--is-ancestor", &target, "HEAD"])
        .is_err()
    {
        return Err(format!("{short_id} isn't part of {branch}'s history.").into());
    }
    if is_merge(repo, id) {
        return Err("A merge commit can't be fixed up.".into());
    }
    let range = format!("{target}..HEAD");
    if !git
        .run(&["rev-list", "--merges", &range])?
        .trim()
        .is_empty()
    {
        return Err(format!(
            "The commits after {short_id} include merges, which can't be rewritten this way."
        )
        .into());
    }
    if git.run(&["diff", "--cached", "--quiet"]).is_ok() {
        return Err("Stage the changes to fix it up with first.".into());
    }
    let parent = repo
        .find_commit(id)
        .map_err(|e| format!("Could not read {short_id}: {e}"))?
        .parent_ids()
        .next()
        .map(|parent| parent.detach().to_string());

    let before = ref_id(repo, &format!("refs/heads/{branch}"));
    let tips = branch_tips(git);
    git.run(&["commit", "--quiet", "--fixup", &target])?;
    // The rebase's to-do list already has the fixup in place (--autosquash), and the
    // branches built on these commits move along (--update-refs): nothing to edit.
    let mut args = vec!["rebase", "--interactive", "--autosquash", "--autostash"];
    if updates_refs(git) {
        args.push("--update-refs");
    }
    args.push(parent.as_deref().unwrap_or("--root"));
    let result = git.run_with_env(&args, &[("GIT_SEQUENCE_EDITOR", ":")]);
    back_up_rewrite(repo, git, &branch, before);
    let moved = moved_along(repo, git, &branch, &tips);
    result?;
    Ok(format!(
        "Fixed up {short_id} with your staged changes{}",
        and_moved(&moved)
    ))
}

/// Give commit `id` of the checked-out branch a new message. The newest one is amended,
/// leaving what's staged out of it; an older one is reworded by an interactive rebase that
/// makes the commits after it again on top of it (and moves the branches built on them
/// along). Its files don't change, so uncommitted changes are put aside meanwhile.
pub(in crate::actions) fn edit_message(
    repo: &gix::Repository,
    git: &Git,
    id: String,
    message: String,
    extra: &mut Extra,
) -> Result<String> {
    let message = message.trim();
    if message.is_empty() {
        return Err("Write the new message first.".into());
    }
    let summary = message.lines().next().unwrap_or_default();
    let branch = current_branch(repo)?;
    let id = commit_id(repo, &id)?;
    let target = id.to_string();
    let short_id = id.to_hex_with_len(7).to_string();
    let before = ref_id(repo, &format!("refs/heads/{branch}"));
    if before == Some(id) {
        git.run(&[
            "commit",
            "--amend",
            "--only",
            "--allow-empty",
            "--quiet",
            "--cleanup=strip",
            "--message",
            message,
        ])
        .map_err(|error| crate::actions::hooks::explain(git, error, false))?;
        back_up_rewrite(repo, git, &branch, before);
        extra.commit = git
            .run(&["rev-parse", "HEAD"])
            .ok()
            .map(|id| id.trim().to_owned());
        return Ok(format!("Edited the message: {summary}"));
    }
    if git
        .run(&["merge-base", "--is-ancestor", &target, "HEAD"])
        .is_err()
    {
        return Err(format!("{short_id} isn't part of {branch}'s history.").into());
    }
    if is_merge(repo, id) {
        return Err(
            "A merge commit's message can only be edited while it's the newest commit.".into(),
        );
    }
    let later: Vec<String> = git
        .run(&["rev-list", "--reverse", &format!("{target}..HEAD")])?
        .lines()
        .map(str::to_owned)
        .collect();
    let parent = repo
        .find_commit(id)
        .map_err(|e| format!("Could not read {short_id}: {e}"))?
        .parent_ids()
        .next()
        .map(|parent| parent.detach().to_string());
    let steps: Vec<RebaseStep> = std::iter::once(RebaseStep {
        id: target,
        action: StepAction::Reword,
        message: Some(message.to_owned()),
    })
    .chain(later.iter().map(|id| RebaseStep {
        id: id.clone(),
        action: StepAction::Pick,
        message: None,
    }))
    .collect();
    let tips = branch_tips(git);
    let result = rewrite(repo, git, parent.as_deref(), &steps, true, None);
    back_up_rewrite(repo, git, &branch, before);
    let moved = moved_along(repo, git, &branch, &tips);
    result?;
    // The commits after it are made again on top of it, as many as before.
    extra.commit = git
        .run(&["rev-parse", &format!("HEAD~{}", later.len())])
        .ok()
        .map(|id| id.trim().to_owned());
    Ok(format!(
        "Edited the message: {summary}{}",
        and_moved(&moved)
    ))
}

/// Make one commit of commits that follow one another on the checked-out branch (`ids`,
/// oldest first), with `message`: the oldest one, given the new message, with the others
/// folded into it (fixups), so it keeps its author and date. The commits after them are
/// made again on top of it, and the branches built on them move along. The files end up as
/// they were, so uncommitted changes are put aside meanwhile and nothing can conflict.
pub(in crate::actions) fn squash_commits(
    repo: &gix::Repository,
    git: &Git,
    ids: Vec<String>,
    message: String,
    extra: &mut Extra,
) -> Result<String> {
    let message = message.trim();
    if message.is_empty() {
        return Err("Write the squashed commit's message first.".into());
    }
    if ids.len() < 2 {
        return Err("Choose two or more commits to squash.".into());
    }
    let branch = current_branch(repo)?;
    let ids = commit_ids(repo, &ids)?;
    if let Some(merge) = ids.iter().find(|id| is_merge(repo, **id)) {
        return Err(format!(
            "{} is a merge commit, and merge commits can't be squashed.",
            merge.to_hex_with_len(7)
        )
        .into());
    }
    let ids: Vec<String> = ids.iter().map(ToString::to_string).collect();
    let (oldest, newest) = (&ids[0], &ids[ids.len() - 1]);
    if git
        .run(&["merge-base", "--is-ancestor", newest, "HEAD"])
        .is_err()
    {
        return Err(format!("{} isn't part of {branch}'s history.", &newest[..7]).into());
    }
    let parent = commit_id(repo, oldest)
        .ok()
        .and_then(|id| repo.find_commit(id).ok())
        .and_then(|commit| commit.parent_ids().next().map(|p| p.detach().to_string()));
    // Exactly these, one after another: nothing else between the oldest and the newest.
    let range = parent
        .as_ref()
        .map_or_else(|| newest.clone(), |parent| format!("{parent}..{newest}"));
    let between: Vec<String> = git
        .run(&["rev-list", "--reverse", &range])?
        .lines()
        .map(str::to_owned)
        .collect();
    if between != ids {
        return Err(
            "The commits to squash have to follow one another, with no other commits between them."
                .into(),
        );
    }
    let later: Vec<String> = git
        .run(&["rev-list", "--reverse", &format!("{newest}..HEAD")])?
        .lines()
        .map(str::to_owned)
        .collect();
    let steps: Vec<RebaseStep> = std::iter::once(RebaseStep {
        id: oldest.clone(),
        action: StepAction::Reword,
        message: Some(message.to_owned()),
    })
    .chain(ids[1..].iter().map(|id| RebaseStep {
        id: id.clone(),
        action: StepAction::Fixup,
        message: None,
    }))
    .chain(later.iter().map(|id| RebaseStep {
        id: id.clone(),
        action: StepAction::Pick,
        message: None,
    }))
    .collect();
    let before = ref_id(repo, &format!("refs/heads/{branch}"));
    let tips = branch_tips(git);
    let result = rewrite(repo, git, parent.as_deref(), &steps, true, None);
    back_up_rewrite(repo, git, &branch, before);
    let moved = moved_along(repo, git, &branch, &tips);
    result?;
    // The commits after them are made again on top of it, as many as before.
    extra.commit = git
        .run(&["rev-parse", &format!("HEAD~{}", later.len())])
        .ok()
        .map(|id| id.trim().to_owned());
    Ok(format!(
        "Squashed {} into one{}",
        count(ids.len(), "commit"),
        and_moved(&moved)
    ))
}
