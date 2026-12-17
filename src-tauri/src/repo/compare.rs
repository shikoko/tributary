//! Comparing two commits (or the branches at them): the files that differ, directly or
//! since they split, how many commits each has that the other doesn't, and which those
//! commits are (with the ones the other already has a cherry-picked copy of).

use std::collections::HashSet;
use std::path::Path;

use gix::ObjectId;
use serde::Serialize;
use ts_rs::TS;

use super::details::file_changes;
use super::open;
use super::status::FileChange;
use crate::error::{Error, Result};
use crate::git::Git;

/// Two commits (or branches) compared: the files that differ, and the commits each has that the other doesn't.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    /// What the files are compared from: `from` itself, or (since they split) where the
    /// two histories meet. None when they don't share any history.
    pub base: Option<String>,
    /// Where the two split (their merge base), whichever way they're compared.
    pub split_at: Option<String>,
    /// Commits in `from`'s history that aren't in `to`'s, and the other way round.
    pub only_from: usize,
    pub only_to: usize,
    /// The files that differ, from `base` to `to`.
    pub files: Vec<FileChange>,
}

fn commit_of(repo: &gix::Repository, id: &str) -> Result<ObjectId> {
    let parsed =
        ObjectId::from_hex(id.as_bytes()).map_err(|e| format!("Invalid commit id {id}: {e}"))?;
    repo.find_commit(parsed)
        .map_err(|e| format!("Could not find commit {id}: {e}"))?;
    Ok(parsed)
}

/// Compare commit `to` with `from`: directly, or with `split`, since the two split (what
/// `to` changed that `from` doesn't have, like a pull request).
pub fn compare(path: &Path, from: &str, to: &str, split: bool) -> Result<Comparison, Error> {
    let repo = open(path)?;
    let from = commit_of(&repo, from)?;
    let to = commit_of(&repo, to)?;
    let workdir = repo
        .workdir()
        .map(Path::to_owned)
        .unwrap_or_else(|| repo.git_dir().to_owned());
    let git = Git::find(workdir)?.in_background();
    let (from_hex, to_hex) = (from.to_string(), to.to_string());

    let split_at = git
        .run(&["merge-base", &from_hex, &to_hex])
        .ok()
        .map(|id| id.trim().to_owned())
        .filter(|id| !id.is_empty());
    let counts = git.run(&[
        "rev-list",
        "--left-right",
        "--count",
        &format!("{from_hex}...{to_hex}"),
    ])?;
    let mut numbers = counts
        .split_whitespace()
        .map(|n| n.parse::<usize>().unwrap_or(0));
    let only_from = numbers.next().unwrap_or(0);
    let only_to = numbers.next().unwrap_or(0);

    let base = if split {
        split_at.clone()
    } else {
        Some(from_hex)
    };
    let tree_of = |id: ObjectId| {
        repo.find_commit(id)
            .and_then(|commit| commit.tree())
            .map_err(|e| format!("Could not read commit {id}: {e}"))
    };
    let after = tree_of(to)?;
    let before = match &base {
        Some(base) => Some(tree_of(commit_of(&repo, base)?)?),
        None => None,
    };
    let changes = repo
        .diff_tree_to_tree(before.as_ref(), &after, None)
        .map_err(|e| format!("Could not compare the commits: {e}"))?;
    let mut files: Vec<FileChange> = changes
        .iter()
        .filter(|change| !change.entry_mode().is_tree())
        .flat_map(file_changes)
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(Comparison {
        base,
        split_at,
        only_from,
        only_to,
        files,
    })
}

/// At most this many missing commits are listed.
const MISSING_LIMIT: usize = 2000;

/// The commits one side of a comparison has that the other doesn't, to list on their own.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MissingCommits {
    /// Where the two sides are now: a branch may have moved since they were compared.
    pub from: String,
    pub to: String,
    /// The commits in `to`'s history that aren't in `from`'s, newest first.
    pub ids: Vec<String>,
    /// Those `from` already has a copy of: a cherry-pick with the same changes, or one
    /// made with `git cherry-pick -x`, which says which commit it was picked from.
    pub picked: Vec<String>,
    /// More commits were missing than are listed.
    pub truncated: bool,
}

/// Commit `id`, or where branch `branch` (a local or remote branch's name) is now when
/// there is one by that name: a comparison names its sides by the commits they were at.
fn side(repo: &gix::Repository, id: &str, branch: Option<&str>) -> Result<ObjectId> {
    if let Some(name) = branch.filter(|name| !name.is_empty()) {
        for full in [format!("refs/heads/{name}"), format!("refs/remotes/{name}")] {
            if let Ok(Some(mut reference)) = repo.try_find_reference(full.as_str())
                && let Ok(commit) = reference.peel_to_commit()
            {
                return Ok(commit.id);
            }
        }
    }
    commit_of(repo, id)
}

/// The ids that the messages in `output` say they were cherry-picked from (`git
/// cherry-pick -x` adds "(cherry picked from commit <id>)").
fn picked_from(output: &str) -> HashSet<String> {
    const MARK: &str = "(cherry picked from commit ";
    output
        .match_indices(MARK)
        .filter_map(|(at, _)| {
            let rest = &output[at + MARK.len()..];
            let id: String = rest.chars().take_while(char::is_ascii_hexdigit).collect();
            (id.len() == 40 && rest[id.len()..].starts_with(')')).then_some(id)
        })
        .collect()
}

/// The commits `to` has that `from` doesn't, newest first, and which of them `from` has a
/// cherry-picked copy of. `from_branch` and `to_branch` name the branches the sides were,
/// so that a branch that has moved since (by a cherry-pick onto it, say) is read where it
/// is now.
pub fn missing(
    path: &Path,
    from: &str,
    from_branch: Option<&str>,
    to: &str,
    to_branch: Option<&str>,
) -> Result<MissingCommits, Error> {
    let repo = open(path)?;
    let from = side(&repo, from, from_branch)?.to_string();
    let to = side(&repo, to, to_branch)?.to_string();
    let workdir = repo
        .workdir()
        .map(Path::to_owned)
        .unwrap_or_else(|| repo.git_dir().to_owned());
    let git = Git::find(workdir)?.in_background();

    // `to`'s side of the two, with "=" for each commit that has one with the same changes
    // on `from`'s side, and ">" for the rest.
    let output = git.run(&[
        "log",
        "--cherry-mark",
        "--right-only",
        "--format=%m%H",
        &format!("--max-count={}", MISSING_LIMIT + 1),
        &format!("{from}...{to}"),
    ])?;
    let mut ids = Vec::new();
    let mut same = HashSet::new();
    for line in output.lines() {
        let (mark, id) = line.split_at_checked(1).unwrap_or_default();
        if id.len() != 40 {
            continue;
        }
        if mark == "=" {
            same.insert(id.to_owned());
        }
        ids.push(id.to_owned());
    }
    let truncated = ids.len() > MISSING_LIMIT;
    ids.truncate(MISSING_LIMIT);

    // Picked with -x: the copy may differ (a conflict was resolved), but says where it's from.
    let output = git.run(&[
        "log",
        "-F",
        "--grep=(cherry picked from commit ",
        "--format=%B",
        &format!("{to}..{from}"),
    ])?;
    let said = picked_from(&output);
    let picked = ids
        .iter()
        .filter(|id| same.contains(*id) || said.contains(*id))
        .cloned()
        .collect();
    Ok(MissingCommits {
        from,
        to,
        ids,
        picked,
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_which_commits_were_picked_from() {
        let a = "a".repeat(40);
        let b = "b".repeat(40);
        let output = format!(
            "Fix it\n\n(cherry picked from commit {a})\n\nAnother\n\n(cherry picked from commit {b})\n(cherry picked from commit abc)\n(cherry picked from commit {a}x)"
        );
        let found = picked_from(&output);
        assert_eq!(found, HashSet::from([a, b]));
        assert!(picked_from("No marks here").is_empty());
    }
}
