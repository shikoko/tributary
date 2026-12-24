//! Commits someone else pushed to a remote branch: ones the checked-out branch doesn't have and
//! that weren't there before the last fetch (see `remote`).

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use crate::error::{Error, Result};
use crate::git::Git;

/// Commits on a remote branch that the checked-out branch doesn't have, and that weren't on
/// it at `since` (where it was before the last fetch): what someone else pushed to it.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UnseenCommits {
    pub count: u32,
    /// The newest few.
    pub commits: Vec<UnseenCommit>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UnseenCommit {
    pub id: String,
    pub summary: String,
    pub author: String,
    /// Seconds since 1970.
    pub time: i64,
}

/// The commits on `reference` (a remote branch: `origin/main`) that HEAD doesn't have, and
/// that `since` (a commit) doesn't either.
pub fn unseen_commits(path: &Path, reference: &str, since: Option<&str>) -> Result<UnseenCommits> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let workdir = repo.workdir().unwrap_or(repo.git_dir()).to_owned();
    let git = Git::find(workdir)?;
    let mut range = vec![reference.to_owned(), "^HEAD".to_owned()];
    if let Some(since) = since.filter(|id| id.chars().all(|c| c.is_ascii_hexdigit())) {
        range.push(format!("^{since}"));
    }
    let range: Vec<&str> = range.iter().map(String::as_str).collect();
    let count = git
        .run(&[&["rev-list", "--count", "--end-of-options"][..], &range].concat())?
        .trim()
        .parse()
        .unwrap_or(0);
    let commits = git
        .run(
            &[
                &[
                    "log",
                    "--max-count=5",
                    "--format=%H%x1f%s%x1f%an%x1f%ct",
                    "--end-of-options",
                ][..],
                &range,
            ]
            .concat(),
        )?
        .lines()
        .filter_map(|line| {
            let mut parts = line.split('\x1f');
            Some(UnseenCommit {
                id: parts.next()?.to_owned(),
                summary: parts.next()?.to_owned(),
                author: parts.next()?.to_owned(),
                time: parts.next()?.trim().parse().ok()?,
            })
        })
        .collect();
    Ok(UnseenCommits { count, commits })
}

/// The files changed by the commits on HEAD that `remote` doesn't have yet.
pub(super) fn files_not_on(git: &Git, remote: &str) -> Vec<String> {
    let remotes = format!("--remotes={remote}");
    let Ok(output) = git.run(&[
        "log",
        "--format=",
        "--name-only",
        "-z",
        "HEAD",
        "--not",
        &remotes,
    ]) else {
        return Vec::new();
    };
    let mut files: Vec<String> = output
        .split(['\0', '\n'])
        .filter(|file| !file.is_empty())
        .map(str::to_owned)
        .collect();
    files.sort();
    files.dedup();
    files
}
