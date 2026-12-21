//! What's needed to open a request for a branch: where it could go, whether it's pushed
//! yet, and what it would bring (see `requests`).

use std::path::Path;

use super::bases::bases_for;
use super::{CommitMessage, NewRequestInfo, RequestChanges, Site, site_of};
use crate::error::{Error, Result};
use crate::git::Git;
use crate::github::Forge;

/// The branches a new request could go into, and which to suggest.
///
/// `branch` is its name on the remote; `local` the local branch, when there is one.
pub async fn new_request_info(
    path: &Path,
    branch: String,
    local: Option<String>,
) -> Result<NewRequestInfo> {
    let site = site_of(path).await?;
    let (forge, remote, signed_in) = match &site {
        Site::GitHub { remote, token, .. } => (Forge::GitHub, remote.clone(), token.is_some()),
        Site::GitLab { project, token } => (Forge::GitLab, project.remote.clone(), token.is_some()),
        Site::Forgejo { repo, sign_in } => (Forge::Forgejo, repo.remote.clone(), sign_in.is_some()),
        Site::Bitbucket { repo, sign_in } => {
            (Forge::Bitbucket, repo.remote.clone(), sign_in.is_some())
        }
    };
    let path = path.to_owned();
    let remote_name = remote.clone();
    let (bases, base, on_remote, changes) = tauri::async_runtime::spawn_blocking(move || {
        let repo = crate::repo::open(&path)?;
        let git = Git::find(path.clone())?;
        let (bases, base) = bases_for(&repo, &git, &remote_name, &branch, local.as_deref());
        let (on_remote, changes) = changes_into(
            &repo,
            &git,
            &path,
            &remote_name,
            &branch,
            local.as_deref(),
            base.as_deref(),
        );
        Ok::<_, Error>((bases, base, on_remote, changes))
    })
    .await
    .map_err(|e| Error::Message(e.to_string()))??;
    Ok(NewRequestInfo {
        forge,
        remote,
        bases,
        base,
        signed_in,
        on_remote,
        unpushed: changes.unpushed,
        commits: changes.commits,
        owners: changes.owners,
    })
}

/// What a new request for `branch` would bring into `base` on `remote`, for when another
/// branch to merge into is picked than the one suggested. `branch` is its name on the
/// remote; `local` the local branch, when there is one.
pub async fn request_changes(
    path: &Path,
    remote: String,
    branch: String,
    local: Option<String>,
    base: String,
) -> Result<RequestChanges> {
    let path = path.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let repo = crate::repo::open(&path)?;
        let git = Git::find(path.clone())?;
        let (_, changes) = changes_into(
            &repo,
            &git,
            &path,
            &remote,
            &branch,
            local.as_deref(),
            Some(&base),
        );
        Ok(changes)
    })
    .await
    .map_err(|e| Error::Message(e.to_string()))?
}

/// Whether `branch` is on `remote` yet, and what a request for it would bring into `base`
/// there: its commits, the owners of the files they change, and the local branch's commits
/// that would be pushed first. Without a base, only those last are counted, and only once
/// the branch is on the remote.
fn changes_into(
    repo: &gix::Repository,
    git: &Git,
    path: &Path,
    remote: &str,
    branch: &str,
    local: Option<&str>,
    base: Option<&str>,
) -> (bool, RequestChanges) {
    let remote_ref = format!("refs/remotes/{remote}/{branch}");
    let on_remote = git
        .run(&["rev-parse", "--verify", "--quiet", &remote_ref])
        .is_ok();
    let base_ref = base.map(|base| format!("refs/remotes/{remote}/{base}"));
    let local_ref = local.map(|name| format!("refs/heads/{name}"));
    let unpushed = match (&local_ref, on_remote, &base_ref) {
        (Some(local_ref), true, _) => count(git, &format!("{remote_ref}..{local_ref}")),
        (Some(local_ref), false, Some(base_ref)) => count(git, &format!("{base_ref}..{local_ref}")),
        _ => 0,
    };
    let Some(base_ref) = base_ref else {
        return (
            on_remote,
            RequestChanges {
                unpushed,
                commits: Vec::new(),
                owners: Vec::new(),
            },
        );
    };
    let head = local_ref.unwrap_or(remote_ref);
    // The files it changes, and who owns them.
    let files = git
        .run(&[
            "diff",
            "--name-only",
            "--no-renames",
            "-z",
            &format!("{base_ref}...{head}"),
        ])
        .unwrap_or_default();
    let files: Vec<&str> = files.split('\0').filter(|f| !f.is_empty()).collect();
    let owners = crate::codeowners::owners_of_all(repo.workdir().unwrap_or(path), &files);
    let commits = git
        .run(&[
            "log",
            "--reverse",
            "--max-count=50",
            "--format=%s%x1f%b%x1e",
            &format!("{base_ref}..{head}"),
        ])
        .map(|log| messages(&log))
        .unwrap_or_default();
    (
        on_remote,
        RequestChanges {
            unpushed,
            commits,
            owners,
        },
    )
}

fn count(git: &Git, range: &str) -> u32 {
    git.run(&["rev-list", "--count", range])
        .ok()
        .and_then(|text| text.trim().parse().ok())
        .unwrap_or(0)
}

/// `git log --format=%s%x1f%b%x1e` as messages.
pub(super) fn messages(log: &str) -> Vec<CommitMessage> {
    log.split('\x1e')
        .filter_map(|entry| {
            let entry = entry.trim_start_matches('\n');
            let (summary, body) = entry.split_once('\x1f')?;
            Some(CommitMessage {
                summary: summary.to_owned(),
                body: body.trim().to_owned(),
            })
        })
        .collect()
}
