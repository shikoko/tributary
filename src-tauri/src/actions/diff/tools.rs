//! Opening a file in the diff or merge tool set up in git (see `diff`).

use std::time::Duration;

use super::{DiffSource, first_parent};
use crate::actions::support::LITERAL;
use crate::actions::validate::{check_file_paths, commit_id};
use crate::error::{Error, Result};
use crate::git::Git;

/// How long to wait for a diff or merge tool to fail before leaving it open.
const TOOL_SETTLE: Duration = Duration::from_secs(2);

/// Open a file's change in the user's diff tool (`git difftool`, as set up in git).
pub(in crate::actions) fn open_in_diff_tool(
    repo: &gix::Repository,
    git: &Git,
    source: DiffSource,
    file: String,
) -> Result<String> {
    let paths = check_file_paths(std::slice::from_ref(&file))?;
    let mut args: Vec<String> = vec!["difftool".into(), "--no-prompt".into()];
    match source {
        DiffSource::Commit { id } => {
            let id = commit_id(repo, &id)?.to_string();
            args.extend([first_parent(repo, &id), id]);
        }
        DiffSource::Range { from, to } => {
            args.push(commit_id(repo, &from)?.to_string());
            args.push(commit_id(repo, &to)?.to_string());
        }
        DiffSource::Staged => args.push("--cached".into()),
        DiffSource::Conflict { .. } => {
            return Err("A conflicted file opens in the merge tool instead.".into());
        }
        DiffSource::Unstaged => {
            // git has nothing to compare a new file with, and would quietly do nothing.
            let tracked = git.run_with_env(&["ls-files", "--error-unmatch", "--", &file], &LITERAL);
            if tracked.is_err() {
                return Err(Error::Message(format!(
                    "{} is new: there's no earlier version to compare it with",
                    crate::actions::support::file_name(&file)
                )));
            }
        }
    }
    args.push("--".into());
    args.extend(paths.iter().map(|path| (*path).to_owned()));
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    git.spawn(&args, TOOL_SETTLE)
        .map_err(|error| tool_error(error, "diff"))?;
    Ok(format!(
        "Opened {} in your diff tool",
        crate::actions::support::file_name(&file)
    ))
}

/// Resolve a conflicted file in the user's merge tool (`git mergetool`). Once the tool
/// saves and closes, git marks the file resolved.
pub(in crate::actions) fn open_in_merge_tool(git: &Git, file: String) -> Result<String> {
    let paths = check_file_paths(std::slice::from_ref(&file))?;
    let mut args = vec!["mergetool", "--no-prompt", "--"];
    args.extend(paths.iter().copied());
    git.spawn(&args, TOOL_SETTLE)
        .map_err(|error| tool_error(error, "merge"))?;
    Ok(format!(
        "Opened {} in your merge tool",
        crate::actions::support::file_name(&file)
    ))
}

/// git's complaint about a missing tool, with what to do about it.
fn tool_error(error: Error, kind: &str) -> Error {
    let message = error.to_string();
    if message.contains("No known")
        || message.contains("is not a valid")
        || message.contains("not configured")
    {
        Error::Message(format!(
            "Git has no {kind} tool set up. Choose one in Settings, under Diff and merge \
             (or with git config --global {kind}.tool <name>), then try again.\n\n{message}"
        ))
    } else {
        error
    }
}
