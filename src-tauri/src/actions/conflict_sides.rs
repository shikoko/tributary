//! Who changed a conflicted file on each side of a merge, rebase, cherry-pick or revert.

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::support::LITERAL;
use super::validate::check_file_paths;
use crate::error::{Error, Result};
use crate::git::Git;

/// The last commit on each side that changed a conflicted file, since the two split.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ConflictSides {
    pub mine: Option<SideCommit>,
    pub theirs: Option<SideCommit>,
}

/// A commit that made one side of a conflict.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SideCommit {
    pub id: String,
    pub summary: String,
    pub author: String,
    /// When it was written, in seconds since the Unix epoch.
    pub time: i64,
}

/// Where a side's changes are in the history: from `tip` back, leaving out what's in `not`.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Commits {
    tip: String,
    not: Vec<String>,
}

impl Commits {
    fn since(tip: &str, not: &str) -> Self {
        Self {
            tip: tip.to_owned(),
            not: vec![format!("^{not}")],
        }
    }

    /// One commit alone.
    fn only(commit: &str) -> Self {
        Self::since(commit, &format!("{commit}^@"))
    }
}

/// Who changed the conflicted `file` in the repository at `path`, on each side.
pub fn conflict_sides(path: &Path, file: &str) -> Result<ConflictSides> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let workdir = repo
        .workdir()
        .ok_or("This repository has no working tree.")?
        .to_owned();
    check_file_paths(std::slice::from_ref(&file.to_owned()))?;
    let git = Git::find(workdir)?.in_background();
    let (mine, theirs) = commits(&repo);
    let last = |commits: Option<Commits>| last_change(&git, &commits?, file);
    Ok(ConflictSides {
        mine: last(mine),
        theirs: last(theirs),
    })
}

/// Which commits are mine and which are theirs, by what's going on.
fn commits(repo: &gix::Repository) -> (Option<Commits>, Option<Commits>) {
    use gix::state::InProgress;
    let read = |name: &str| {
        let text = std::fs::read_to_string(repo.git_dir().join(name)).ok()?;
        let id = text.lines().next()?.trim();
        gix::ObjectId::from_hex(id.as_bytes())
            .ok()
            .map(|id| id.to_string())
    };
    match repo.state() {
        Some(InProgress::Merge) => match read("MERGE_HEAD") {
            Some(theirs) => (
                Some(Commits::since("HEAD", &theirs)),
                Some(Commits::since(&theirs, "HEAD")),
            ),
            None => (None, None),
        },
        Some(
            InProgress::Rebase | InProgress::RebaseInteractive | InProgress::ApplyMailboxRebase,
        ) => match read("REBASE_HEAD") {
            // Your commits made again so far are on top of theirs: they aren't theirs.
            Some(mine) => {
                let onto = read("rebase-merge/onto").or_else(|| read("rebase-apply/onto"));
                let onto = onto.unwrap_or_else(|| "HEAD".to_owned());
                (
                    Some(Commits::only(&mine)),
                    Some(Commits::since(&onto, &format!("{mine}^@"))),
                )
            }
            None => (None, None),
        },
        Some(InProgress::CherryPick | InProgress::CherryPickSequence) => {
            match read("CHERRY_PICK_HEAD") {
                Some(picked) => (
                    Some(Commits::since("HEAD", &format!("{picked}^@"))),
                    Some(Commits::only(&picked)),
                ),
                None => (None, None),
            }
        }
        Some(InProgress::Revert | InProgress::RevertSequence) => match read("REVERT_HEAD") {
            Some(reverted) => (
                Some(Commits::since("HEAD", &reverted)),
                Some(Commits::only(&reverted)),
            ),
            None => (None, None),
        },
        _ => (None, None),
    }
}

/// The last of `commits` that changed `file`.
fn last_change(git: &Git, commits: &Commits, file: &str) -> Option<SideCommit> {
    let mut args = vec!["log", "-1", "--format=%H%x00%an%x00%at%x00%s", &commits.tip];
    args.extend(commits.not.iter().map(String::as_str));
    args.extend(["--", file]);
    parse_commit(&git.run_with_env(&args, &LITERAL).ok()?)
}

fn parse_commit(output: &str) -> Option<SideCommit> {
    let mut parts = output.trim_end_matches('\n').splitn(4, '\0');
    let id = parts.next().filter(|id| !id.is_empty())?.to_owned();
    let author = parts.next()?.to_owned();
    let time = parts.next()?.parse().ok()?;
    let summary = parts.next()?.to_owned();
    Some(SideCommit {
        id,
        summary,
        author,
        time,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_commit_git_lists() {
        assert_eq!(
            parse_commit("abc\0Maya Chen\x001700000000\0Save drafts\0as you type\n"),
            Some(SideCommit {
                id: "abc".into(),
                summary: "Save drafts\0as you type".into(),
                author: "Maya Chen".into(),
                time: 1_700_000_000,
            })
        );
        assert_eq!(parse_commit(""), None);
        assert_eq!(parse_commit("abc\0Maya\0soon\0x"), None);
    }

    #[test]
    fn says_which_commits_to_look_in() {
        assert_eq!(
            Commits::only("abc"),
            Commits {
                tip: "abc".into(),
                not: vec!["^abc^@".into()],
            }
        );
        assert_eq!(Commits::since("HEAD", "abc").not, ["^abc"]);
    }
}
