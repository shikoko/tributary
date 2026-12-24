//! The two versions of each file a change is between, as git keeps them: what a commit
//! changed, or what differs between two. The files are the ones [`super::details`] and
//! [`super::compare`] list, under the same names.

use gix::ObjectId;
use gix::object::tree::EntryMode;
use gix::object::tree::diff::ChangeDetached;

use super::details::{file_changes, stash_untracked_tree};
use super::status::FileStatus;
use crate::error::Result;

/// A file's version before a change and after it: none for one that wasn't there, or isn't a
/// file (a submodule).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Versions {
    pub before: Option<ObjectId>,
    pub after: Option<ObjectId>,
}

/// The files commit `id` changed, compared to its first parent, and for a stash the new files
/// in it.
pub(crate) fn versions_in(repo: &gix::Repository, id: ObjectId) -> Result<Vec<(String, Versions)>> {
    let commit = repo
        .find_commit(id)
        .map_err(|e| format!("Could not find commit {id}: {e}"))?;
    let parents: Vec<ObjectId> = commit.parent_ids().map(gix::Id::detach).collect();
    let mut found = differences(repo, parents.first().copied(), id)?;
    if let Some(untracked) = stash_untracked_tree(repo, &parents)
        && let Ok(changes) = repo.diff_tree_to_tree(None, &untracked, None)
    {
        found.extend(changes.iter().flat_map(versions));
    }
    Ok(found)
}

/// The files that differ from commit `from` (nothing at all, without one) to commit `to`.
pub(crate) fn differences(
    repo: &gix::Repository,
    from: Option<ObjectId>,
    to: ObjectId,
) -> Result<Vec<(String, Versions)>> {
    let tree_of = |id: ObjectId| {
        repo.find_commit(id)
            .and_then(|commit| commit.tree())
            .map_err(|e| format!("Could not read commit {id}: {e}"))
    };
    let before = from.map(tree_of).transpose()?;
    let after = tree_of(to)?;
    let changes = repo
        .diff_tree_to_tree(before.as_ref(), &after, None)
        .map_err(|e| format!("Could not compare the commits: {e}"))?;
    Ok(changes.iter().flat_map(versions).collect())
}

/// What `change` is between, for each file it's listed as.
fn versions(change: &ChangeDetached) -> Vec<(String, Versions)> {
    if change.entry_mode().is_tree() {
        return Vec::new();
    }
    let file = |mode: &EntryMode, id: &ObjectId| mode.is_blob_or_symlink().then_some(*id);
    let (before, after) = match change {
        ChangeDetached::Addition { entry_mode, id, .. } => (None, file(entry_mode, id)),
        ChangeDetached::Deletion { entry_mode, id, .. } => (file(entry_mode, id), None),
        ChangeDetached::Modification {
            previous_entry_mode,
            previous_id,
            entry_mode,
            id,
            ..
        } => (file(previous_entry_mode, previous_id), file(entry_mode, id)),
        ChangeDetached::Rewrite {
            source_entry_mode,
            source_id,
            entry_mode,
            id,
            ..
        } => (file(source_entry_mode, source_id), file(entry_mode, id)),
    };
    file_changes(change)
        .into_iter()
        .map(|file| {
            let versions = match file.status {
                // The file a copy was made from is still there: the copy is all new.
                FileStatus::Added | FileStatus::Untracked | FileStatus::Copied => Versions {
                    before: None,
                    after,
                },
                FileStatus::Deleted => Versions {
                    before,
                    after: None,
                },
                _ => Versions { before, after },
            };
            (file.path, versions)
        })
        .collect()
}
