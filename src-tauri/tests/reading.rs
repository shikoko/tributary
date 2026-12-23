//! Reading repositories: history, refs, uncommitted changes, stashes, the reflog.

mod common;

use common::{TempRepo, files, head, options, remote_turn, run, with_identity};
use tributary_lib::actions::Action;
use tributary_lib::error::Error;
use tributary_lib::graph::LineKind;
use tributary_lib::repo::{
    CommitRow, FileStatus, LoadOptions, NEW_FOLDER_FILES_LISTED, RefKind, RepoSnapshot, RowKind,
};
use tributary_lib::{actions, repo};

#[path = "reading/files.rs"]
mod files;
#[path = "reading/history.rs"]
mod history;
#[path = "reading/refreshing.rs"]
mod refreshing;
#[path = "reading/searching.rs"]
mod searching;
#[path = "reading/sizes.rs"]
mod sizes;
#[path = "reading/stashes.rs"]
mod stashes;

/// The row of commit or stash `id`.
fn row<'a>(snapshot: &'a RepoSnapshot, id: &str) -> &'a CommitRow {
    snapshot
        .commits
        .iter()
        .find(|row| row.id == id)
        .unwrap_or_else(|| panic!("{id} isn't a row"))
}

/// The position of `id` among the rows.
fn position(snapshot: &RepoSnapshot, id: &str) -> usize {
    snapshot
        .commits
        .iter()
        .position(|row| row.id == id)
        .unwrap_or_else(|| panic!("{id} isn't a row"))
}

/// Whether the graph draws a line from `child`'s row into `parent`'s node.
fn drawn_into(snapshot: &RepoSnapshot, child: &str, parent: &str) -> bool {
    let child = position(snapshot, child) as u32;
    row(snapshot, parent)
        .graph
        .lines
        .iter()
        .any(|line| line.kind == LineKind::Top && line.children.contains(&child))
}

/// The labels of the stashes that aren't rows, with what each was made from.
fn unlisted_stashes(snapshot: &RepoSnapshot) -> Vec<(String, String, Vec<String>)> {
    snapshot
        .unlisted
        .iter()
        .filter(|row| row.kind == RowKind::Stash)
        .flat_map(|row| {
            row.refs
                .iter()
                .map(|label| (label.name.clone(), row.id.clone(), row.parents.clone()))
        })
        .collect()
}
