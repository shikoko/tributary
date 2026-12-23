//! The values some actions take besides names and ids: locks, branch tips, rebase steps,
//! and how to merge or which side of a conflict to keep.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A Git LFS lock: its id, and the file it's on (for messages).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct LockRef {
    pub id: String,
    pub path: String,
}

/// How to merge.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum MergeMode {
    /// Like `git merge`: fast-forward when possible, otherwise a merge commit.
    #[default]
    Default,
    /// Always make a merge commit (`--no-ff`).
    NoFastForward,
    /// Put all the changes together, staged, to commit as one commit (`--squash`).
    Squash,
}

/// Which version of a conflicted file to keep.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    /// The checked-out branch's version (for a rebase, the branch being rebased).
    Mine,
    /// The version being merged, picked or rebased onto.
    Theirs,
}

/// A branch and the commit it points to: a local one with, to restore it as it was, its
/// upstream (`branch.<name>.remote` and `branch.<name>.merge`), or a remote's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct BranchTip {
    pub name: String,
    pub id: String,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub remote: Option<String>,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub merge: Option<String>,
    /// The remote whose branch it is, like `origin`: none for a local branch.
    #[ts(optional = nullable)]
    #[serde(default, rename = "onRemote")]
    pub on_remote: Option<String>,
}

/// One commit in an interactive rebase.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RebaseStep {
    pub id: String,
    pub action: StepAction,
    /// The new message, for [`StepAction::Reword`].
    #[ts(optional = nullable)]
    #[serde(default)]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum StepAction {
    Pick,
    /// Keep the commit with a new message.
    Reword,
    /// Combine with the commit before it, keeping both messages.
    Squash,
    /// Combine with the commit before it, keeping only that commit's message.
    Fixup,
    Drop,
}
