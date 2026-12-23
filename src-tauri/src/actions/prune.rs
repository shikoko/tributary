//! Finding branches to prune, and the commits deleting a branch would lose.

use std::path::Path;

use gix::ObjectId;
use gix::bstr::ByteSlice;
use serde::Serialize;
use ts_rs::TS;

use super::remote::default_remote;
use super::support::{ref_id, summary_of};
use crate::error::{Error, Result};
use crate::git::Git;

mod candidates;

pub use candidates::{BranchCopy, PruneCandidate, PruneInfo, merged_counts, prune_candidates};

/// Commits that would be lost with a branch: on it, and on no other branch, remote
/// branch or tag.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LostCommits {
    pub count: u32,
    /// The newest few.
    pub commits: Vec<CommitBrief>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CommitBrief {
    pub id: String,
    pub summary: String,
    pub time: i64,
}

/// Commits that deleting `reference` (`refs/heads/…` or `refs/remotes/…`) would lose: on it,
/// and on no other branch, remote branch or tag.
pub fn lost_commits(path: &Path, reference: &str) -> Result<LostCommits, Error> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let workdir = repo.workdir().unwrap_or(repo.git_dir()).to_owned();
    let git = Git::find(workdir)?;
    ref_id(&repo, reference).ok_or_else(|| format!("There is no {reference}."))?;
    // `--exclude` takes a pattern: match the name exactly.
    let exact = |name: &str| -> String {
        name.chars()
            .flat_map(|c| match c {
                '*' | '?' | '[' | '\\' => vec!['\\', c],
                _ => vec![c],
            })
            .collect()
    };
    let others: Vec<String> = if let Some(name) = reference.strip_prefix("refs/heads/") {
        vec![
            format!("--exclude={}", exact(name)),
            "--branches".into(),
            "--remotes".into(),
            "--tags".into(),
        ]
    } else if let Some(name) = reference.strip_prefix("refs/remotes/") {
        vec![
            "--branches".into(),
            format!("--exclude={}", exact(name)),
            "--remotes".into(),
            "--tags".into(),
        ]
    } else {
        return Err(format!("{reference} isn't a branch.").into());
    };
    let mut range = vec![reference, "--not"];
    range.extend(others.iter().map(String::as_str));
    let count = git
        .run(&[&["rev-list", "--count"][..], &range].concat())?
        .trim()
        .parse()
        .unwrap_or(0);
    let commits = git
        .run(&[&["rev-list", "--max-count=5"][..], &range].concat())?
        .lines()
        .filter_map(|line| {
            let id = ObjectId::from_hex(line.trim().as_bytes()).ok()?;
            let (summary, time) = summary_of(&repo, id);
            Some(CommitBrief {
                id: id.to_string(),
                summary,
                time,
            })
        })
        .collect();
    Ok(LostCommits { count, commits })
}

/// The branch pruning measures "merged" against, as (`origin/main`, `refs/remotes/origin/main`):
/// the default remote's default branch, or a local main, master, develop or trunk.
pub(super) fn prune_base(repo: &gix::Repository) -> Option<(String, String)> {
    let usual = ["main", "master", "develop", "trunk"];
    let exists = |full: &str| repo.try_find_reference(full).ok().flatten().is_some();
    if let Ok(remote) = default_remote(repo) {
        // What the remote calls its default branch, as recorded by clone or `remote set-head`.
        let head = repo
            .try_find_reference(format!("refs/remotes/{remote}/HEAD").as_str())
            .ok()
            .flatten()
            .and_then(|reference| match reference.target() {
                gix::refs::TargetRef::Symbolic(name) => {
                    Some(name.as_bstr().to_str_lossy().into_owned())
                }
                gix::refs::TargetRef::Object(_) => None,
            })
            .filter(|full| exists(full));
        let found = head.or_else(|| {
            usual
                .iter()
                .map(|name| format!("refs/remotes/{remote}/{name}"))
                .find(|full| exists(full))
        });
        if let Some(full) = found {
            let display = full
                .strip_prefix("refs/remotes/")
                .unwrap_or(&full)
                .to_owned();
            return Some((display, full));
        }
    }
    usual
        .iter()
        .find(|name| exists(&format!("refs/heads/{name}")))
        .map(|name| (name.to_string(), format!("refs/heads/{name}")))
}
