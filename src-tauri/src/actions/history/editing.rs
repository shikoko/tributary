//! Changing what a commit holds: stopping on it with its changes staged, then saving it and
//! making the commits after it again on top (see `history`).

use gix::bstr::ByteSlice;

use super::put_aside::{
    CLASHED, clashed, note_put_aside, pop_by_id, put_aside, put_aside_ids, put_back_when_done,
    rebasing,
};
use super::todo::rewrite;
use crate::actions::backups::back_up_rewrite;
use crate::actions::stacks::{and_moved, branch_tips, moved_along};
use crate::actions::support::{is_merge, ref_id};
use crate::actions::validate::{commit_id, current_branch};
use crate::actions::{Extra, RebaseStep, StepAction};
use crate::error::Result;
use crate::git::Git;
use crate::repo::EDITING_MARKER;
use crate::said::said;

/// Stop on commit `id` of the checked-out branch with its changes staged, to change what it
/// holds: an interactive rebase picks it and stops, and a soft reset takes it off again.
/// Uncommitted changes are put aside until it's saved or given up (see [`PUT_ASIDE`]).
pub(in crate::actions) fn edit_contents(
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
        return Err(said!("failed.idIsntPartOfBranchsHistory", id = short_id, branch).into());
    }
    if is_merge(repo, id) {
        return Err(said!("failed.aMergeCommitsContentsCantBeEdited").into());
    }
    let commit = repo
        .find_commit(id)
        .map_err(|e| format!("Could not read {short_id}: {e}"))?;
    let summary = commit
        .message()
        .map(|m| m.summary().to_str_lossy().into_owned())
        .unwrap_or_default();
    let Some(parent) = commit
        .parent_ids()
        .next()
        .map(|parent| parent.detach().to_string())
    else {
        return Err(said!("failed.theFirstCommitsContentsCantBeEdited").into());
    };
    let later: Vec<String> = git
        .run(&["rev-list", "--reverse", &format!("{target}..HEAD")])?
        .lines()
        .map(str::to_owned)
        .collect();
    let steps: Vec<RebaseStep> = std::iter::once(&target)
        .chain(&later)
        .map(|id| RebaseStep {
            id: id.clone(),
            action: StepAction::Pick,
            message: None,
        })
        .collect();
    let before = ref_id(repo, &format!("refs/heads/{branch}"));
    // Uncommitted changes, new files too, are put aside while it's edited, so that its own
    // changes are the only ones there (git's autostash would leave new files among them).
    let put = put_aside(
        git,
        &format!("Tributary: your changes from before editing {short_id}"),
    )?;
    let result = rewrite(repo, git, Some(&parent), &steps, false, Some(&target));
    back_up_rewrite(repo, git, &branch, before);
    if let Some(id) = &put {
        if rebasing(repo) {
            note_put_aside(repo, id)?;
        } else if pop_by_id(git, id).is_err() {
            let error = result
                .err()
                .map_or_else(String::new, |e| format!("{e}\n\n"));
            return Err(format!("{error}Your uncommitted changes are in the stash list.").into());
        }
    }
    result?;
    // Stopped right after picking it: take it off again, keeping its changes staged.
    git.run(&["reset", "--soft", "HEAD~1"])?;
    std::fs::write(repo.git_dir().join(EDITING_MARKER), format!("{target}\n"))
        .map_err(|e| format!("Could not start editing it: {e}"))?;
    Ok(format!("Editing {short_id} {summary}"))
}

/// Commit the staged changes as the commit being edited, with `message` and its author and
/// date, then make the commits after it again on top. Changes that aren't staged stay
/// uncommitted. `branch` and `tip` are where the edit started from, to check it still is.
pub(in crate::actions) fn save_edited_commit(
    repo: &gix::Repository,
    git: &Git,
    message: String,
    no_verify: bool,
    branch: String,
    tip: String,
    extra: &mut Extra,
) -> Result<String> {
    let message = message.trim();
    if message.is_empty() {
        return Err(said!("failed.writeACommitMessageFirst").into());
    }
    let summary = message.lines().next().unwrap_or_default();
    let editing = crate::repo::editing(repo)
        .filter(|editing| editing.tip == tip)
        .ok_or_else(|| said!("failed.noCommitIsBeingEditedAnyMore"))?;
    let head_name =
        std::fs::read_to_string(repo.git_dir().join("rebase-merge/head-name")).unwrap_or_default();
    if head_name.trim() != format!("refs/heads/{branch}") {
        return Err(said!("failed.noCommitIsBeingEditedAnyMore").into());
    }
    if git.run(&["diff", "--cached", "--quiet"]).is_ok() {
        return Err(said!("failed.nothingIsStagedStageWhatTheCommit").into());
    }
    let short_id = &editing.id[..7];
    // Its author and when it was written stay as they were.
    let date = git.run(&["log", "-1", "--format=%ad", "--date=raw", &editing.id])?;
    let date = format!("@{}", date.trim());
    let mut args = vec!["commit", "--quiet", "--cleanup=strip", "--message", message];
    if no_verify {
        args.push("--no-verify");
    }
    git.run_with_env(
        &args,
        &[
            ("GIT_AUTHOR_NAME", &editing.author_name),
            ("GIT_AUTHOR_EMAIL", &editing.author_email),
            ("GIT_AUTHOR_DATE", &date),
        ],
    )
    .map_err(|error| crate::actions::hooks::explain(git, error, false))?;
    let edited = git.run(&["rev-parse", "HEAD"])?.trim().to_owned();
    let _ = std::fs::remove_file(repo.git_dir().join(EDITING_MARKER));
    // What's left out of it is put aside too while the commits after it are made again
    // (git won't carry on with changes that aren't staged).
    if let Some(id) = put_aside(
        git,
        &format!("Tributary: left out of {short_id} while editing it"),
    )? {
        note_put_aside(repo, &id)?;
    }
    let put = put_aside_ids(repo);
    let tips = branch_tips(git);
    let result = git.run(&["rebase", "--continue"]);
    let moved = moved_along(repo, git, &branch, &tips);
    let put_back = put_back_when_done(repo, git, &put);
    if let Err(error) = result {
        return Err(match put_back {
            None if !put.is_empty() => format!(
                "{error}\n\nYour other uncommitted changes are put aside in the stash list until it's done."
            )
            .into(),
            Some(false) => format!("{error}\n\n{CLASHED}.").into(),
            _ => error,
        });
    }
    extra.commit = Some(edited);
    extra.backup = ref_id(repo, &format!("refs/heads/{branch}")).map(|id| id.to_string());
    Ok(format!(
        "Saved the edited commit: {summary}{}{}",
        and_moved(&moved),
        clashed(put_back)
    ))
}
