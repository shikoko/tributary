//! A submodule's change in a diff: the commits it moved from and to (see `diff`).

use serde::Serialize;
use ts_rs::TS;

use super::{DiffLine, FileDiff, LineKind};
use crate::git::Git;

/// A submodule moved from one commit to another.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SubmoduleChange {
    pub before: Option<String>,
    pub after: Option<String>,
    /// Its own files have uncommitted changes.
    pub dirty: bool,
    /// The commits it moved forward by, newest first (or back by, when `rewound`), as far
    /// as its checked-out copy knows them.
    pub commits: Vec<SubmoduleCommit>,
    pub rewound: bool,
    /// There are more commits than listed.
    pub more: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SubmoduleCommit {
    pub id: String,
    pub summary: String,
}

/// Submodule changes list at most this many commits.
const MAX_SUBMODULE_COMMITS: usize = 50;

/// A submodule's diff is a "Subproject commit <id>" line for each side.
pub(super) fn submodule_change(diff: &FileDiff) -> Option<SubmoduleChange> {
    let lines: Vec<&DiffLine> = diff.hunks.iter().flat_map(|hunk| &hunk.lines).collect();
    if lines.is_empty() {
        return None;
    }
    let mut change = SubmoduleChange::default();
    for line in lines {
        let id = line.text.strip_prefix("Subproject commit ")?;
        let (id, dirty) = match id.strip_suffix("-dirty") {
            Some(id) => (id, true),
            None => (id, false),
        };
        match line.kind {
            LineKind::Removed => change.before = Some(id.to_owned()),
            LineKind::Added => {
                change.after = Some(id.to_owned());
                change.dirty |= dirty;
            }
            LineKind::Context => return None,
        }
    }
    Some(change)
}

/// The commits between a submodule's two commits, from its checked-out copy.
pub(super) fn with_commits(git: &Git, file: &str, mut change: SubmoduleChange) -> SubmoduleChange {
    let (Some(before), Some(after)) = (change.before.clone(), change.after.clone()) else {
        return change;
    };
    let folder = git.workdir().join(file);
    if before == after || !folder.join(".git").exists() {
        return change;
    }
    let Ok(inside) = Git::find(folder).map(|git| git.in_background()) else {
        return change;
    };
    let limit = (MAX_SUBMODULE_COMMITS + 1).to_string();
    let log = |range: String| -> Vec<SubmoduleCommit> {
        inside
            .run(&["log", "--format=%H%x00%s", "-n", &limit, &range, "--"])
            .unwrap_or_default()
            .lines()
            .filter_map(|line| {
                let (id, summary) = line.split_once('\0')?;
                Some(SubmoduleCommit {
                    id: id.to_owned(),
                    summary: summary.to_owned(),
                })
            })
            .collect()
    };
    let mut commits = log(format!("{before}..{after}"));
    if commits.is_empty() {
        commits = log(format!("{after}..{before}"));
        change.rewound = !commits.is_empty();
    }
    change.more = commits.len() > MAX_SUBMODULE_COMMITS;
    commits.truncate(MAX_SUBMODULE_COMMITS);
    change.commits = commits;
    change
}
