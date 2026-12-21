//! Git's own interactive rebase, with the to-do list written for it instead of edited by
//! hand (see `history`).

use crate::actions::stacks::{branch_tips, updates_refs};
use crate::actions::validate::{commit_id, current_branch};
use crate::actions::{RebaseStep, StepAction};
use crate::error::{Error, Result};
use crate::git::Git;

/// Rewrite the commits after `onto` (every commit, from the first, without it): git's own
/// interactive rebase, with the to-do list written for it instead of edited by hand. With
/// `autostash`, uncommitted changes are put aside while it runs, and put back after. With
/// `stop_after`, it stops right after that commit, before the branches on it move along.
pub(super) fn rewrite(
    repo: &gix::Repository,
    git: &Git,
    onto: Option<&str>,
    steps: &[RebaseStep],
    autostash: bool,
    stop_after: Option<&str>,
) -> Result<String, Error> {
    let branch = current_branch(repo)?;
    let onto = onto
        .map(|onto| commit_id(repo, onto).map(|id| id.to_string()))
        .transpose()?;
    if let Some(onto) = &onto
        && git
            .run(&["merge-base", "--is-ancestor", onto, "HEAD"])
            .is_err()
    {
        return Err(format!("{} isn't part of {branch}'s history.", &onto[..7]).into());
    }
    let range = onto
        .as_ref()
        .map_or_else(|| "HEAD".to_owned(), |onto| format!("{onto}..HEAD"));
    if !git
        .run(&["rev-list", "--merges", &range])?
        .trim()
        .is_empty()
    {
        return Err(
            "Those commits include merges, which can't be rewritten this way. Use git in a terminal for this one."
                .into(),
        );
    }
    let mut expected: Vec<String> = git
        .run(&["rev-list", &range])?
        .lines()
        .map(str::to_owned)
        .collect();
    if expected.is_empty() {
        return Err("There are no commits after that one to rewrite.".into());
    }
    let mut given: Vec<String> = steps.iter().map(|step| step.id.clone()).collect();
    expected.sort();
    given.sort();
    if given != expected {
        return Err("The branch changed. Refresh and try again.".into());
    }
    match steps.iter().find(|step| step.action != StepAction::Drop) {
        None => {
            return Err(
                "Every commit would be dropped. To do that, hard reset to the commit instead."
                    .into(),
            );
        }
        Some(first) if matches!(first.action, StepAction::Squash | StepAction::Fixup) => {
            return Err(
                "The oldest commit kept can't be squashed or fixed up: there's no commit before it to combine with."
                    .into(),
            );
        }
        _ => {}
    }

    // The to-do list and new messages live in the git folder until the rebase is done
    // (it may stop for conflicts and be continued later).
    let folder = repo.git_dir().join("tributary-rebase");
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).map_err(|e| format!("Could not prepare the rebase: {e}"))?;
    let executable = sh_quote(&git.script_program());
    // Other branches pointing at these commits (stacked on them): moved along with them,
    // as git's own --update-refs does, by an update-ref line after each one's commit.
    let update_refs = updates_refs(git);
    let mut stacked: std::collections::HashMap<String, Vec<String>> =
        std::collections::HashMap::new();
    if update_refs {
        for (name, id) in branch_tips(git) {
            if name != branch {
                stacked.entry(id).or_default().push(name);
            }
        }
    }
    let mut todo = String::new();
    for (index, step) in steps.iter().enumerate() {
        let id = &step.id;
        match step.action {
            StepAction::Pick => todo.push_str(&format!("pick {id}\n")),
            StepAction::Squash => todo.push_str(&format!("squash {id}\n")),
            StepAction::Fixup => todo.push_str(&format!("fixup {id}\n")),
            StepAction::Drop => todo.push_str(&format!("drop {id}\n")),
            StepAction::Reword => {
                let message = step
                    .message
                    .as_deref()
                    .map(str::trim)
                    .filter(|m| !m.is_empty())
                    .ok_or("Write the new message for each commit you reword.")?;
                let file = folder.join(format!("message-{index}.txt"));
                std::fs::write(&file, message)
                    .map_err(|e| format!("Could not prepare the rebase: {e}"))?;
                let file = sh_quote(&git.path_arg(&file)?);
                todo.push_str(&format!(
                    "pick {id}\nexec {executable} commit --amend --quiet --allow-empty --cleanup=strip --file {file}\n"
                ));
            }
        }
        if stop_after == Some(id.as_str()) {
            todo.push_str("break\n");
        }
        for name in stacked.get(id).into_iter().flatten() {
            todo.push_str(&format!("update-ref refs/heads/{name}\n"));
        }
    }
    let todo_file = folder.join("todo");
    std::fs::write(&todo_file, todo).map_err(|e| format!("Could not prepare the rebase: {e}"))?;
    // git hands its to-do file to this "editor", which replaces it with ours.
    let editor = format!("cp {}", sh_quote(&git.path_arg(&todo_file)?));
    let mut args = vec!["rebase", "--interactive", "--no-autosquash"];
    if update_refs {
        args.push("--update-refs");
    }
    if autostash {
        args.push("--autostash");
    }
    args.push(onto.as_deref().unwrap_or("--root"));
    git.run_with_env(&args, &[("GIT_SEQUENCE_EDITOR", &editor)])?;
    let _ = std::fs::remove_dir_all(&folder);
    Ok(format!("Rewrote {}'s history", branch))
}

/// A string in single quotes for git's shell, with forward slashes (git's shell on
/// Windows reads `C:/…` paths too).
fn sh_quote(text: &str) -> String {
    format!("'{}'", text.replace('\\', "/").replace('\'', "'\\''"))
}
