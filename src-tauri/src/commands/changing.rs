//! Running an action on a repository, cloning or making one, and what an action needs to
//! know first: what can be pruned, pushed or moved, backups, shelves, and a repository's
//! settings (Git LFS, identity, signing, speed-ups, submodules).

use std::path::PathBuf;

use tauri::{AppHandle, Emitter};

use crate::actions::{self, Action, Outcome};
use crate::error::Result;
use crate::{git, locks};

use super::blocking;

/// An `action-progress` event: how far an action has got, and the repository it runs in
/// (none for a clone), since actions can run in several at once.
#[derive(Clone, serde::Serialize)]
struct ProgressEvent<'a> {
    path: Option<&'a str>,
    #[serde(flatten)]
    progress: &'a git::Progress,
}

/// Change the repository: commit, stash, checkout, branch, merge, fetch, pull, push, …
/// Fetches, pulls and pushes report their progress as `action-progress` events.
#[tauri::command]
pub async fn run_action(app: AppHandle, path: String, action: Action) -> Result<Outcome> {
    blocking(move || {
        actions::run_with_progress(&PathBuf::from(&path), action, &|progress| {
            let event = ProgressEvent {
                path: Some(&path),
                progress: &progress,
            };
            let _ = app.emit("action-progress", event);
        })
    })
    .await
}

/// Clone `url` into a new folder `name` inside `parent`, reporting progress as
/// `action-progress` events. Returns the new repository's folder. `options` can make the
/// clone smaller: without Git LFS files, only some folders, or only recent history.
#[tauri::command]
pub async fn clone_repository(
    app: AppHandle,
    url: String,
    parent: String,
    name: String,
    options: Option<actions::CloneOptions>,
) -> Result<String> {
    let options = options.unwrap_or_default();
    blocking(move || {
        actions::clone_repository(&url, &PathBuf::from(parent), &name, &options, &|progress| {
            let _ = app.emit("action-progress", progress);
        })
        .map(|path| path.display().to_string())
    })
    .await
}

/// Create a new repository in an existing folder.
#[tauri::command]
pub async fn init_repository(path: String) -> Result<String> {
    blocking(move || actions::init_repository(&PathBuf::from(path))).await
}

/// Branches that could be pruned, here and on the remote (gone from the remote, merged into
/// `into`, or with no commits for `idle_days`).
#[tauri::command]
pub async fn prune_candidates(
    path: String,
    idle_days: Option<u32>,
    into: Option<String>,
) -> Result<actions::PruneInfo> {
    blocking(move || actions::prune_candidates(&PathBuf::from(path), idle_days, into.as_deref()))
        .await
}

/// How many branches that could be pruned, other than `without`, are merged into each of `into`.
#[tauri::command]
pub async fn merged_counts(
    path: String,
    into: Vec<String>,
    without: Vec<String>,
) -> Result<Vec<u32>> {
    blocking(move || actions::merged_counts(&PathBuf::from(path), &into, &without)).await
}

/// Where branches were before Tributary deleted, reset, rebased or force-pushed them.
#[tauri::command]
pub async fn branch_backups(path: String) -> Result<Vec<actions::Backup>> {
    blocking(move || actions::backups(&PathBuf::from(path))).await
}

/// Commits that deleting a branch would lose.
#[tauri::command]
pub async fn lost_commits(path: String, reference: String) -> Result<actions::LostCommits> {
    blocking(move || actions::lost_commits(&PathBuf::from(path), &reference)).await
}

/// What a branch whose remote branch is gone could go with instead.
#[tauri::command]
pub async fn upstream_choices(path: String, branch: String) -> Result<actions::UpstreamChoices> {
    blocking(move || actions::upstream_choices(&PathBuf::from(path), &branch)).await
}

/// The tags here that a remote (the default remote when none is given) doesn't have yet.
#[tauri::command]
pub async fn tags_to_push(path: String, remote: Option<String>) -> Result<actions::TagsToPush> {
    blocking(move || actions::tags_to_push(&PathBuf::from(path), remote)).await
}

/// The branches with commits a remote doesn't have, to choose which to push.
#[tauri::command]
pub async fn branches_to_push(
    path: String,
    remote: Option<String>,
) -> Result<actions::BranchesToPush> {
    blocking(move || actions::branches_to_push(&PathBuf::from(path), remote)).await
}

/// The branches a fetch set aside, which the remote no longer has and whose work is nowhere
/// else here: to keep them as branches, or forget them.
#[tauri::command]
pub async fn set_aside_branches(path: String) -> Result<Vec<actions::RememberedBranch>> {
    blocking(move || actions::set_aside_branches(&PathBuf::from(path))).await
}

/// Whether `branch`'s remote branch was rebased elsewhere with its commits: each of its own
/// commits, and its version there (None when it hasn't diverged, or none of them are there).
#[tauri::command]
pub async fn rebased_upstream(
    path: String,
    branch: String,
) -> Result<Option<actions::RebasedUpstream>> {
    blocking(move || actions::rebased_upstream(&PathBuf::from(path), &branch)).await
}

/// Before a remote moves to `url`: what the new address has, and which remembered branches
/// it doesn't, whose work would be lost.
#[tauri::command]
pub async fn move_check(path: String, remote: String, url: String) -> Result<actions::MoveCheck> {
    blocking(move || actions::move_check(&PathBuf::from(path), remote, url)).await
}

/// What someone else pushed to a remote branch since it was at `since`, that HEAD doesn't have.
#[tauri::command]
pub async fn unseen_commits(
    path: String,
    reference: String,
    since: Option<String>,
) -> Result<actions::UnseenCommits> {
    blocking(move || actions::unseen_commits(&PathBuf::from(path), &reference, since.as_deref()))
        .await
}

/// The files locked with Git LFS, and who locked them.
#[tauri::command]
pub async fn lfs_locks(path: String) -> Result<locks::Locks> {
    blocking(move || locks::locks(&PathBuf::from(path))).await
}

/// The diff and merge tools set up in git, and with `list`, the ones it finds here.
#[tauri::command]
pub async fn diff_tool_settings(
    path: Option<String>,
    list: bool,
) -> Result<actions::DiffToolSettings> {
    blocking(move || actions::diff_tool_settings(path.as_deref().map(std::path::Path::new), list))
        .await
}

/// Open diffs (or conflicts) in this tool from now on, in every repository (git's own
/// `diff.tool` or `merge.tool`).
#[tauri::command]
pub async fn set_diff_tool(
    path: Option<String>,
    merge: bool,
    tool: Option<String>,
    command: Option<String>,
) -> Result<String> {
    blocking(move || {
        actions::set_diff_tool(
            path.as_deref().map(std::path::Path::new),
            merge,
            tool,
            command,
            actions::Scope::Global,
        )
    })
    .await
}

/// Which files the repository stores with Git LFS, and which big ones it could.
#[tauri::command]
pub async fn lfs_settings(path: String) -> Result<actions::LfsSettings> {
    blocking(move || actions::lfs_settings(&PathBuf::from(path))).await
}

/// Who commits are made as in the repository, here and usually.
#[tauri::command]
pub async fn repo_identity(path: String) -> Result<actions::RepoIdentity> {
    blocking(move || actions::repo_identity(&PathBuf::from(path))).await
}

/// How the repository is set up for a game project, check by check.
#[tauri::command]
pub async fn take_snapshot(
    path: String,
    max_bytes: u64,
    keep_days: u32,
) -> Result<Option<actions::Snapshot>> {
    blocking(move || actions::take_snapshot(&PathBuf::from(path), max_bytes, keep_days)).await
}

#[tauri::command]
pub async fn local_history(path: String) -> Result<Vec<actions::Snapshot>> {
    blocking(move || actions::local_history(&PathBuf::from(path))).await
}

#[tauri::command]
pub async fn shelves(path: String, fetch: bool) -> Result<Vec<actions::Shelf>> {
    blocking(move || actions::shelves(&PathBuf::from(path), fetch)).await
}

#[tauri::command]
pub async fn project_setup(path: String) -> Result<actions::ProjectSetup> {
    blocking(move || actions::project_setup(&PathBuf::from(path))).await
}

/// The message new commits start from (git's commit.template).
#[tauri::command]
pub async fn commit_template(path: String) -> Result<actions::CommitTemplate> {
    blocking(move || actions::commit_template(&PathBuf::from(path))).await
}

/// What a patch file holds, and whether it applies to the files as they are.
#[tauri::command]
pub async fn patch_info(path: String, file: String) -> Result<actions::PatchInfo> {
    blocking(move || actions::patch_info(&PathBuf::from(path), &PathBuf::from(file))).await
}

/// How merging `from` into `into` (the checked-out commit, when None) would go, without
/// merging: whether it conflicts, and where.
#[tauri::command]
pub async fn merge_check(
    path: String,
    from: String,
    into: Option<String>,
) -> Result<actions::MergeCheck> {
    blocking(move || actions::merge_check(&PathBuf::from(path), &from, into.as_deref())).await
}

/// What moving local branch `branch` to commit `to` would do: how far it goes, what it
/// leaves on no branch, and what pushing it there would replace.
#[tauri::command]
pub async fn branch_move(path: String, branch: String, to: String) -> Result<actions::BranchMove> {
    blocking(move || actions::branch_move(&PathBuf::from(path), &branch, &to)).await
}

/// Commits as one patch, oldest first, to copy.
#[tauri::command]
pub async fn patch_text(path: String, ids: Vec<String>) -> Result<String> {
    blocking(move || actions::patch_text(&PathBuf::from(path), &ids)).await
}

/// How big the repository is, and which of git's speed-ups are on.
#[tauri::command]
pub async fn speed_settings(path: String) -> Result<actions::SpeedSettings> {
    blocking(move || actions::speed_settings(&PathBuf::from(path))).await
}

/// Which folders the repository has checked out, and which it could.
#[tauri::command]
pub async fn sparse_settings(path: String) -> Result<actions::SparseSettings> {
    blocking(move || actions::sparse_settings(&PathBuf::from(path))).await
}

/// The repository's Unity project, if it has one, and how Smart Merge is set up for it.
#[tauri::command]
pub async fn unity_setup(path: String) -> Result<actions::UnitySetup> {
    blocking(move || actions::unity_setup(&PathBuf::from(path))).await
}

/// How commits in a repository are signed, and the keys there are to sign with.
#[tauri::command]
pub async fn signing_settings(path: String) -> Result<actions::SigningSettings> {
    blocking(move || actions::signing_settings(&PathBuf::from(path))).await
}

/// The SSH keys in ~/.ssh, by their public halves.
#[tauri::command]
pub async fn ssh_keys() -> Result<Vec<actions::SshKey>> {
    blocking(|| Ok(actions::ssh_keys())).await
}

/// The keys commits could be signed with, for an identity: GPG's and the SSH ones in ~/.ssh.
#[tauri::command]
pub async fn signing_keys() -> Result<Vec<actions::SigningKey>> {
    blocking(actions::signing_keys).await
}

/// Make a new Ed25519 SSH key in ~/.ssh with ssh-keygen (never over one already there).
#[tauri::command]
pub async fn generate_ssh_key(
    name: String,
    comment: String,
    passphrase: String,
) -> Result<actions::SshKey> {
    blocking(move || actions::generate_ssh_key(&name, &comment, &passphrase)).await
}

/// Whether a host (like github.com) lets the key in, and as whom.
#[tauri::command]
pub async fn check_ssh_key(host: String, public_key: String) -> Result<actions::SshCheck> {
    blocking(move || actions::check_ssh_key(&host, &public_key)).await
}

/// The repository's submodules, and whether each is at the commit it records.
#[tauri::command]
pub async fn submodules(path: String) -> Result<Vec<actions::Submodule>> {
    blocking(move || actions::submodules(&PathBuf::from(path))).await
}

/// Download a commit's Git LFS files that aren't here yet, all at once, in the background:
/// looking through its files doesn't wait for each to download as it's opened.
#[tauri::command]
pub async fn prefetch_lfs(path: String, commit: String) -> Result<()> {
    blocking(move || actions::prefetch_lfs(&PathBuf::from(path), &commit)).await
}
