//! What loading a repository gives the frontend, and what to load (see `snapshot`).

use std::collections::BTreeMap;
use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use crate::graph::GraphRow;
use crate::links::WebRemote;
use crate::repo::operation::Operation;
use crate::repo::refs::{HiddenRef, RefLabel, Upstream};
use crate::repo::status::WorktreeStatus;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RepoSnapshot {
    /// The repository's working directory (or git directory for bare repositories).
    pub path: String,
    pub name: String,
    /// `true` for a repository without a working tree.
    pub bare: bool,
    /// The checked out branch, or `None` when HEAD is detached or unborn.
    pub head_branch: Option<String>,
    /// The remote branch the checked-out branch pulls from, if it has one.
    pub upstream: Option<Upstream>,
    /// Names of the configured remotes, like `origin`.
    pub remotes: Vec<String>,
    /// The local branches that push to another remote than the one they pull from, with
    /// that remote: `{ "feature/tour": "fork" }`.
    pub push_remotes: BTreeMap<String, String>,
    /// A merge, rebase, cherry-pick or revert that stopped, usually because of conflicts.
    pub operation: Option<Operation>,
    /// A bisect under way.
    pub bisect: Option<crate::repo::Bisect>,
    /// Only the checked-out branch's own history (first parents) was loaded.
    pub first_parent: bool,
    pub head_commit: Option<String>,
    /// Commits, plus a row for uncommitted changes and one for each stash.
    pub commits: Vec<CommitRow>,
    /// Uncommitted changes, or `None` when the working tree is clean (or there is none).
    pub worktree: Option<WorktreeStatus>,
    /// The number of graph columns needed to draw every row.
    pub lane_count: u16,
    /// `true` when there are more commits than were loaded.
    pub truncated: bool,
    /// Branches, remote branches and tags left out of the graph because they're hidden
    /// (or not soloed), so they can still be listed and shown again.
    pub hidden_refs: Vec<HiddenRef>,
    /// Remotes whose repository has a web page.
    pub web_remotes: Vec<WebRemote>,
    /// The name and email address commits are made with here (`user.name`, `user.email`).
    pub user: Option<Identity>,
    /// When the repository was last fetched from (seconds since the Unix epoch).
    pub last_fetched: Option<i64>,
    /// Local branches whose remote branch was deleted (typically merged pull requests),
    /// apart from the checked-out branch and long-lived ones like main.
    pub gone_branches: Vec<String>,
    /// After a squash merge: the message prepared for committing it.
    pub squash_message: Option<String>,
    /// For a repository inside WSL (on Windows): where it is there, and its git.
    pub wsl: Option<WslRepository>,
    /// Only the commits that changed these paths were loaded (a file's history on its own).
    pub paths: Vec<String>,
    /// Only these commits were loaded (a search's matches on their own), as asked for.
    pub only: Vec<String>,
    /// With `paths` or `only`: the commits that branches, tags and stashes point to that
    /// aren't rows, so they can still be listed. Otherwise, the stashes that aren't rows:
    /// all of them in the first-parent view, and any made from a commit too far back to
    /// be loaded. They're not drawn.
    pub unlisted: Vec<CommitRow>,
}

/// A repository inside WSL, the Windows Subsystem for Linux, whose git is the one installed
/// in its distribution.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WslRepository {
    /// The distribution it's in, like "Debian".
    pub distro: String,
    /// Its folder there, like "/home/sam/notebook".
    pub path: String,
    /// The version of git installed in the distribution. None when it has none, and
    /// Windows' own git runs instead, if there is one.
    pub git: Option<String>,
}

impl WslRepository {
    /// The repository at `workdir`, when it's inside WSL (only on Windows).
    pub(crate) fn of(workdir: &Path) -> Option<Self> {
        crate::git::wsl::describe(workdir).map(|(at, git)| WslRepository {
            distro: at.distro,
            path: at.path,
            git,
        })
    }
}

/// The name and email address commits are made with (`user.name`, `user.email`).
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub name: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CommitRow {
    /// The commit id, or [`WORKTREE_ID`] for the uncommitted changes row.
    pub id: String,
    pub kind: RowKind,
    pub summary: String,
    pub author_name: String,
    pub author_email: String,
    /// Author time, in seconds since the Unix epoch.
    pub time: i64,
    /// Commit time, in seconds since the Unix epoch.
    pub commit_time: i64,
    pub parents: Vec<String>,
    pub refs: Vec<RefLabel>,
    pub graph: GraphRow,
}

/// The id of the row that stands for uncommitted changes.
pub const WORKTREE_ID: &str = "worktree";

/// What a row in the graph stands for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum RowKind {
    Commit,
    /// A stash entry, drawn on top of the commit it was made from. When that commit is on
    /// no branch anymore (rebased, or its branch deleted), it's drawn joined to the newest
    /// commit before it that is.
    Stash,
    /// Uncommitted changes in the working tree, drawn on top of `HEAD`.
    Worktree,
}

/// What to load.
#[derive(Debug, Clone, Default)]
pub struct LoadOptions {
    /// At most this many commits.
    pub limit: usize,
    /// Read uncommitted changes. That can take a while in large working trees, so the
    /// app first loads without them.
    pub include_status: bool,
    /// Only the checked-out branch's own history: HEAD and its first parents.
    pub first_parent: bool,
    /// Full names of branches, remote branches and tags to leave out, like `refs/heads/old`.
    pub hidden: Vec<String>,
    /// When not empty, only these refs (and the checked-out branch) are shown.
    pub solo: Vec<String>,
    /// When not empty, only the commits that changed these paths (relative to the
    /// working tree), drawn with git's simplified history.
    pub paths: Vec<String>,
    /// When not empty, only these commits (by id), each joined to the nearest ones among
    /// them before it. With `paths` too, only those of them that changed the paths.
    pub only: Vec<String>,
}
