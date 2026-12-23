//! Commands that read a repository: its history and graph, a commit, diffs, searches,
//! blame, who works on what, and what's checked out where.

use std::path::PathBuf;

use tauri::{AppHandle, Emitter};

use crate::actions;
use crate::error::Result;
use crate::repo;

use super::{DEFAULT_LIMIT, blocking};

/// Load a repository's history and graph layout, and optionally its uncommitted changes.
/// With `first_parent`, only the checked-out branch's own history is loaded. `hidden`
/// refs (full names) are left out; when `solo` isn't empty, only those refs are shown.
/// With `paths`, only the commits that changed them; with `only`, only those commits.
// Each argument is one of the command's own, as the frontend sends them.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn open_repository(
    path: String,
    limit: Option<usize>,
    include_status: Option<bool>,
    first_parent: Option<bool>,
    hidden: Option<Vec<String>>,
    solo: Option<Vec<String>>,
    paths: Option<Vec<String>>,
    only: Option<Vec<String>>,
) -> Result<repo::RepoSnapshot> {
    let options = repo::LoadOptions {
        limit: limit.unwrap_or(DEFAULT_LIMIT),
        include_status: include_status.unwrap_or(true),
        first_parent: first_parent.unwrap_or(false),
        hidden: hidden.unwrap_or_default(),
        solo: solo.unwrap_or_default(),
        paths: paths.unwrap_or_default(),
        only: only.unwrap_or_default(),
    };
    blocking(move || repo::load_with(&PathBuf::from(path), options)).await
}

/// Only the open repository's uncommitted changes, after something that changed nothing else
/// (staging a file, say): its history needn't be read again.
#[tauri::command]
pub async fn uncommitted_changes(path: String) -> Result<Option<repo::WorktreeStatus>> {
    blocking(move || repo::uncommitted_changes(&PathBuf::from(path))).await
}

/// The full message and changed files of one commit.
#[tauri::command]
pub async fn commit_details(path: String, id: String) -> Result<repo::CommitDetails> {
    blocking(move || repo::details(&PathBuf::from(path), &id)).await
}

/// Watch the open repository for changes made outside the app, emitting `repo-changed`
/// (a [`crate::watch::RepoChanged`]) after each burst of them. Replaces the repository
/// watched before.
#[tauri::command]
pub async fn watch_repository(
    app: AppHandle,
    state: tauri::State<'_, crate::watch::Watching>,
    path: String,
) -> Result<()> {
    let workdir = PathBuf::from(&path);
    let emitter = app.clone();
    crate::watch::watch(&state, &workdir, move |burst| {
        let _ = emitter.emit("repo-changed", burst.of(path.clone()));
    })
    .map_err(Into::into)
}

/// Stop watching (no repository is open).
#[tauri::command]
pub fn stop_watching(state: tauri::State<'_, crate::watch::Watching>) {
    crate::watch::stop(&state);
}

/// The files that differ between two commits (directly, or since they split), and how
/// many commits each has that the other doesn't.
#[tauri::command]
pub async fn compare_commits(
    path: String,
    from: String,
    to: String,
    split: bool,
) -> Result<repo::Comparison> {
    blocking(move || repo::compare(&PathBuf::from(path), &from, &to, split)).await
}

/// The commits `to` has that `from` doesn't, and which of them `from` already has a
/// cherry-picked copy of. `from_branch` and `to_branch` name the branches the sides were.
#[tauri::command]
pub async fn missing_commits(
    path: String,
    from: String,
    from_branch: Option<String>,
    to: String,
    to_branch: Option<String>,
) -> Result<repo::MissingCommits> {
    blocking(move || {
        repo::missing(
            &PathBuf::from(path),
            &from,
            from_branch.as_deref(),
            &to,
            to_branch.as_deref(),
        )
    })
    .await
}

/// What the Unreal actors among `files` are (their names in the editor, classes and
/// levels), at commit `at`, or in the working tree. Files not there are read at
/// `fallback` (by default, the first parent or the checked-out commit).
#[tauri::command]
pub async fn actor_names(
    path: String,
    at: Option<String>,
    fallback: Option<String>,
    files: Vec<String>,
) -> Result<std::collections::HashMap<String, crate::unreal::ActorName>> {
    blocking(move || {
        crate::unreal::actor_names(
            &PathBuf::from(path),
            at.as_deref(),
            fallback.as_deref(),
            &files,
        )
    })
    .await
}

/// The commits that changed a file or folder.
#[tauri::command]
pub async fn file_history(path: String, file: String) -> Result<actions::FileHistory> {
    blocking(move || actions::file_history(&PathBuf::from(path), &file)).await
}

/// Which changed files are big and not in Git LFS, and which are lockable.
#[tauri::command]
pub async fn file_checks(
    path: String,
    files: Vec<String>,
    deleted: Option<Vec<String>>,
    threshold: u64,
) -> Result<actions::FileChecks> {
    let deleted = deleted.unwrap_or_default();
    blocking(move || actions::file_checks(&PathBuf::from(path), &files, &deleted, threshold)).await
}

/// How big the files a change is made of are, before it and after it. `files`: the ones to
/// look at, for staged or unstaged changes; a commit's or a comparison's are found by themselves.
#[tauri::command]
pub async fn file_sizes(
    path: String,
    source: actions::DiffSource,
    files: Vec<repo::FileChange>,
) -> Result<std::collections::HashMap<String, actions::FileSize>> {
    blocking(move || actions::file_sizes(&PathBuf::from(path), &source, &files)).await
}

/// Whether Git LFS works in the repository: installed, set up, files downloaded.
#[tauri::command]
pub async fn lfs_health(path: String) -> Result<Option<actions::LfsHealth>> {
    blocking(move || actions::lfs_health(&PathBuf::from(path))).await
}

/// Files you're working on (`changed`: your uncommitted changes, plus your branch's
/// commits) that other recently changed branches also changed since yours split off.
#[tauri::command]
pub async fn changed_elsewhere(
    path: String,
    changed: Vec<String>,
) -> Result<Vec<actions::Overlap>> {
    blocking(move || actions::changed_elsewhere(&PathBuf::from(path), &changed)).await
}

/// The remote branch that already has a commit, if one does (the upstream first).
#[tauri::command]
pub async fn pushed_to(path: String, id: String) -> Result<Option<String>> {
    blocking(move || actions::pushed_to(&PathBuf::from(path), &id)).await
}

/// Where a recent repository stands: its branch, ahead and behind, uncommitted changes.
#[tauri::command]
pub async fn repo_summary(path: String) -> Result<repo::RepoSummary> {
    blocking(move || Ok(repo::summary(&PathBuf::from(path)))).await
}

/// The repository's remotes and their addresses (without passwords or tokens).
#[tauri::command]
pub async fn remotes(path: String) -> Result<Vec<actions::RemoteInfo>> {
    blocking(move || actions::remotes(&PathBuf::from(path))).await
}

/// Why a file is ignored: the rule that leaves it out, if one does.
#[tauri::command]
pub async fn ignore_reason(path: String, file: String) -> Result<actions::IgnoreReason> {
    blocking(move || actions::ignore_reason(&PathBuf::from(path), &file)).await
}

/// What makes the repository big: the biggest files in its history, by folder and kind.
#[tauri::command]
pub async fn repo_size(path: String) -> Result<actions::RepoSize> {
    blocking(move || actions::repo_size(&PathBuf::from(path))).await
}

/// What arrived on the remote branches you follow since you last had the repository open.
#[tauri::command]
pub async fn since_then(
    path: String,
    seen: Vec<crate::since::SeenTip>,
    paths: Vec<String>,
) -> Result<Vec<crate::since::SinceThen>> {
    blocking(move || crate::since::since_then(&PathBuf::from(path), seen, paths)).await
}

/// Local branches built on other unmerged branches, and those whose base was rewritten.
#[tauri::command]
pub async fn branch_stacks(path: String) -> Result<Vec<actions::Stacked>> {
    blocking(move || actions::branch_stacks(&PathBuf::from(path))).await
}

/// Where a branch pointed before, newest first (from its reflog).
#[tauri::command]
pub async fn branch_versions(path: String, name: String) -> Result<Vec<actions::BranchVersion>> {
    blocking(move || actions::branch_versions(&PathBuf::from(path), &name)).await
}

/// How version `new` of a branch differs from version `old`, commit by commit.
#[tauri::command]
pub async fn range_diff(
    path: String,
    old: String,
    new: String,
    base: Option<String>,
    branch: Option<String>,
) -> Result<actions::RangeDiff> {
    blocking(move || {
        actions::range_diff(
            &PathBuf::from(path),
            &old,
            &new,
            base.as_deref(),
            branch.as_deref(),
        )
    })
    .await
}

/// What changed in a file: in a commit, staged, or not staged yet.
#[tauri::command]
pub async fn file_diff(
    path: String,
    source: actions::DiffSource,
    file: String,
    old_path: Option<String>,
    ignore_whitespace: Option<bool>,
) -> Result<actions::FileDiff> {
    blocking(move || {
        actions::file_diff(
            &PathBuf::from(path),
            source,
            &file,
            old_path.as_deref(),
            ignore_whitespace.unwrap_or(false),
        )
    })
    .await
}

/// The commits in every branch that changed a file whose path matches `query`, or that
/// added or removed `query` in their code.
#[tauri::command]
pub async fn search_commits(
    path: String,
    mode: actions::SearchMode,
    query: String,
) -> Result<actions::SearchResult> {
    blocking(move || actions::search_commits(&PathBuf::from(path), mode, &query)).await
}

/// Every kind of match for `query` at once (but code): commits by message and id, authors,
/// and files.
#[tauri::command]
pub async fn search_overview(path: String, query: String) -> Result<actions::SearchOverview> {
    blocking(move || actions::search_overview(&PathBuf::from(path), &query)).await
}

/// The commit `query` names (an id or its start, a branch, a tag, or a day), for Go to Commit.
#[tauri::command]
pub async fn find_commit(path: String, query: String) -> Result<Option<String>> {
    blocking(move || actions::find_commit(&PathBuf::from(path), &query)).await
}

/// What the team changed in the last `days` days: kinds of file, hotspots, lines of code.
#[tauri::command]
pub async fn team_work(path: String, days: u32) -> Result<actions::TeamWork> {
    blocking(move || actions::team_work(&PathBuf::from(path), days)).await
}

/// How many people committed, and how many commits, on any branch in the last `days` days.
#[tauri::command]
pub async fn team_pulse(path: String, days: u32) -> Result<actions::TeamPulse> {
    blocking(move || actions::team_pulse(&PathBuf::from(path), days)).await
}

/// Who committed where in the last `days` days, on which branches.
#[tauri::command]
pub async fn team_activity(path: String, days: u32) -> Result<actions::TeamActivity> {
    blocking(move || actions::team_activity(&PathBuf::from(path), days)).await
}

/// Who changed each line of a file last: in the working tree, or at commit `at`.
#[tauri::command]
pub async fn blame_file(path: String, file: String, at: Option<String>) -> Result<actions::Blame> {
    blocking(move || actions::blame(&PathBuf::from(path), &file, at.as_deref())).await
}

/// A conflicted file as it is now, with its conflict markers, to resolve in the app.
#[tauri::command]
pub async fn conflict_text(path: String, file: String) -> Result<actions::ConflictText> {
    blocking(move || actions::conflict_text(&PathBuf::from(path), &file)).await
}

/// Who changed a conflicted file on each side: the last commit there that did.
#[tauri::command]
pub async fn conflict_sides(path: String, file: String) -> Result<actions::ConflictSides> {
    blocking(move || actions::conflict_sides(&PathBuf::from(path), &file)).await
}

/// How much space the local copies of Git LFS files take.
#[tauri::command]
pub async fn lfs_storage(path: String) -> Result<Option<actions::LfsStorage>> {
    blocking(move || actions::lfs_storage_of(&PathBuf::from(path))).await
}

/// The repository's working trees: the main one and the linked ones.
#[tauri::command]
pub async fn worktrees(path: String) -> Result<Vec<repo::Worktree>> {
    blocking(move || repo::worktrees(&PathBuf::from(path))).await
}

/// HEAD's reflog, newest first.
#[tauri::command]
pub async fn reflog(path: String, limit: Option<usize>) -> Result<Vec<repo::ReflogEntry>> {
    blocking(move || repo::reflog(&PathBuf::from(path), limit.unwrap_or(300))).await
}

/// Where the remote branches point, and which one the checked-out branch tracks.
#[tauri::command]
pub async fn remote_state(path: String) -> Result<repo::RemoteState> {
    blocking(move || repo::remote_state(&PathBuf::from(path))).await
}

/// The commits reachable from `to` but not from `from`.
#[tauri::command]
pub async fn commits_between(path: String, from: String, to: String) -> Result<repo::NewCommits> {
    blocking(move || repo::commits_between(&PathBuf::from(path), &from, &to)).await
}
