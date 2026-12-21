//! Pull requests (GitHub) and merge requests (GitLab) in the app: what's needed to open
//! one for a branch, opening it, and one request's details: its description, reviews,
//! checks and whether it can be merged. The sites are asked with the token git keeps for
//! them, as for the badges on the branch labels.

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::{Error, Result};
use crate::github::{CheckState, Forge};

mod bases;
mod changing;
mod drafting;
mod recent;

pub use bases::{Distance, closest_base, request_bases};
pub use changing::{RequestChange, change_request, create_request};
pub use drafting::{new_request_info, request_changes};
pub use recent::{RecentRequest, recent_requests};

/// What the dialog for a new pull request starts from.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NewRequestInfo {
    pub forge: Forge,
    /// The remote on the site, like "origin".
    pub remote: String,
    /// The branches on that remote, to merge into (without the remote's name).
    pub bases: Vec<String>,
    /// The one to start on: the long-lived branch it was made from (main, develop, dev,
    /// release…), else the remote's default branch.
    pub base: Option<String>,
    /// Git keeps a token for the site (without one, the request is opened in the browser).
    pub signed_in: bool,
    /// The branch is on the remote already.
    pub on_remote: bool,
    /// Commits of the local branch that aren't on the remote yet.
    pub unpushed: u32,
    /// The commits the request would bring into the suggested base, oldest first (at most 50).
    pub commits: Vec<CommitMessage>,
    /// Who owns the files it changes, by the repository's CODEOWNERS (most files first).
    pub owners: Vec<String>,
}

/// What a new request for a branch would bring into one of the branches it could go into:
/// read again when another one is picked than the one suggested.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RequestChanges {
    /// Commits of the local branch that aren't on the remote yet.
    pub unpushed: u32,
    /// The commits the request would bring into the base, oldest first (at most 50).
    pub commits: Vec<CommitMessage>,
    /// Who owns the files it changes, by the repository's CODEOWNERS (most files first).
    pub owners: Vec<String>,
}

/// A commit's message: its first line, and the rest.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CommitMessage {
    pub summary: String,
    pub body: String,
}

/// A pull request to open: `branch` (on the remote) into `base`.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NewRequest {
    pub branch: String,
    pub base: String,
    pub title: String,
    #[ts(as = "Option<_>", optional)]
    #[serde(default)]
    pub body: String,
    #[ts(as = "Option<_>", optional)]
    #[serde(default)]
    pub draft: bool,
    /// People (`@user`) and teams (`@org/team`) to ask for a review.
    #[ts(as = "Option<_>", optional)]
    #[serde(default)]
    pub reviewers: Vec<String>,
}

/// Where a request is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum RequestState {
    Open,
    Draft,
    Merged,
    Closed,
}

/// Whether a request can be merged as it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Mergeable {
    /// Nothing in the way.
    Ready,
    /// Its branch conflicts with the one it goes into.
    Conflicts,
    /// Its branch is behind the one it goes into, which must be merged in first.
    Behind,
    /// Something else must happen first: approvals, passing checks, resolved threads.
    Blocked,
    /// The site is still working it out.
    Checking,
}

/// What a reviewer made of a request.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ReviewState {
    Approved,
    ChangesRequested,
    Commented,
    /// Asked to review, and hasn't yet.
    Requested,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RequestReview")]
pub struct Review {
    pub author: String,
    pub state: ReviewState,
}

/// One check (GitHub) or pipeline job (GitLab).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RequestCheck")]
pub struct Check {
    pub name: String,
    /// None when it was skipped, or neither passed nor failed.
    pub state: Option<CheckState>,
    /// Its page on the site.
    pub url: Option<String>,
    /// A line about it, like the stage of a GitLab job.
    pub detail: Option<String>,
    /// When it started running (RFC 3339), if it has.
    pub started_at: Option<String>,
    /// When it finished (RFC 3339), if it has.
    pub finished_at: Option<String>,
    /// What it's part of, to group it by: its GitHub workflow (or the app that ran it),
    /// or its GitLab stage.
    pub workflow: Option<String>,
    /// What started that, in words, like "on push to develop".
    pub trigger: Option<String>,
    /// Its GitHub check suite, which tells which workflow run it's part of.
    #[serde(skip)]
    pub suite: Option<u64>,
}

/// One pull (or merge) request in full.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RequestDetails {
    pub number: u64,
    pub title: String,
    pub url: String,
    /// Its description, as written (Markdown).
    pub body: String,
    pub author: String,
    pub state: RequestState,
    /// The branch it goes into, and its own.
    pub base: String,
    pub branch: String,
    /// When it was opened (RFC 3339).
    pub created: String,
    pub additions: Option<u64>,
    pub deletions: Option<u64>,
    pub files: Option<u64>,
    pub comments: u64,
    /// None when it's closed, merged or a draft.
    pub mergeable: Option<Mergeable>,
    pub reviews: Vec<Review>,
    pub checks: Vec<Check>,
    pub forge: Forge,
    /// The commits it's between: where the branch it goes into is, and its own branch's
    /// last commit (to compare them in the app once they're fetched).
    pub base_sha: Option<String>,
    pub head_sha: Option<String>,
    /// It merges by itself once its checks pass (GitHub's auto-merge, GitLab's "merge when
    /// the pipeline succeeds").
    pub auto_merge: bool,
}

/// The site the repository's pull requests are on, and its token.
pub(crate) enum Site {
    GitHub {
        remote: String,
        full_name: String,
        token: Option<String>,
    },
    GitLab {
        project: crate::gitlab::Project,
        token: Option<String>,
    },
    /// Codeberg, or another Forgejo server, with the sign-in git keeps for it.
    Forgejo {
        repo: crate::forgejo::Repo,
        sign_in: Option<crate::git::Credential>,
    },
    /// Bitbucket Cloud, with the sign-in git keeps for its API (an Atlassian account's email
    /// and an API token).
    Bitbucket {
        repo: crate::bitbucket::Repo,
        sign_in: Option<crate::git::Credential>,
    },
}

impl Site {
    /// Whether git keeps a sign-in for the site.
    pub(crate) fn signed_in(&self) -> bool {
        match self {
            Site::GitHub { token, .. } | Site::GitLab { token, .. } => token.is_some(),
            Site::Forgejo { sign_in, .. } | Site::Bitbucket { sign_in, .. } => sign_in.is_some(),
        }
    }
}

/// The repository's site (GitHub, then GitLab, then a Forgejo server, then Bitbucket, like
/// the badges),
/// with the token git keeps.
pub(crate) fn site(path: &Path) -> Result<Site> {
    use crate::accounts::repo_sign_in;
    if let Some((remote, full_name)) = crate::github::github_repository(path)? {
        let token =
            repo_sign_in(path, &remote, crate::github::HOST).map(|sign_in| sign_in.password);
        return Ok(Site::GitHub {
            remote,
            full_name,
            token,
        });
    }
    if let Some(project) = crate::gitlab::gitlab_project(path)? {
        let token =
            repo_sign_in(path, &project.remote, &project.host).map(|sign_in| sign_in.password);
        return Ok(Site::GitLab { project, token });
    }
    if let Some(repo) = crate::forgejo::forgejo_repo(path)? {
        let sign_in = crate::forgejo::stored_sign_in(path, &repo);
        return Ok(Site::Forgejo { repo, sign_in });
    }
    if let Some(repo) = crate::bitbucket::bitbucket_repo(path)? {
        let sign_in = crate::bitbucket::stored_sign_in(path);
        return Ok(Site::Bitbucket { repo, sign_in });
    }
    Err("This repository isn't on GitHub, GitLab, Bitbucket or a Forgejo server.".into())
}

pub(crate) async fn site_of(path: &Path) -> Result<Site> {
    // A remote on a server not known yet may be on one that runs Forgejo: ask it first.
    crate::forgejo::servers::recognize(path).await;
    let path = path.to_owned();
    tauri::async_runtime::spawn_blocking(move || site(&path))
        .await
        .map_err(|e| Error::Message(e.to_string()))?
}

/// One request's details: description, reviews, checks, and whether it can be merged.
pub async fn request_details(path: &Path, number: u64) -> Result<RequestDetails> {
    match site_of(path).await? {
        Site::GitHub {
            full_name, token, ..
        } => crate::github::pulls::details(&full_name, token.as_deref(), number).await,
        Site::GitLab { project, token } => {
            crate::gitlab::details(&project, token.as_deref(), number).await
        }
        Site::Forgejo { repo, sign_in } => {
            crate::forgejo::pulls::details(&repo, sign_in.as_ref(), number).await
        }
        Site::Bitbucket { repo, sign_in } => {
            crate::bitbucket::pulls::details(&repo, sign_in.as_ref(), number, path).await
        }
    }
}

/// The message of an error answer from GitHub or GitLab: GitHub's `message` and
/// `errors[].message`, or GitLab's `message` (text, a list, or fields with lists) or `error`.
pub(crate) fn error_message(body: &serde_json::Value) -> Option<String> {
    use serde_json::Value;
    fn text(value: &Value) -> Option<String> {
        match value {
            Value::String(text) => Some(text.clone()),
            Value::Array(items) => {
                let parts: Vec<String> = items.iter().filter_map(text).collect();
                (!parts.is_empty()).then(|| parts.join(" "))
            }
            Value::Object(fields) => {
                let parts: Vec<String> = fields
                    .iter()
                    .filter_map(|(field, value)| text(value).map(|t| format!("{field} {t}")))
                    .collect();
                (!parts.is_empty()).then(|| parts.join("; "))
            }
            _ => None,
        }
    }
    // GitHub's details say more than its "Validation Failed".
    let details: Vec<String> = body
        .get("errors")
        .and_then(Value::as_array)
        .map(|errors| {
            errors
                .iter()
                .filter_map(|error| error.get("message").and_then(text))
                .collect()
        })
        .unwrap_or_default();
    if !details.is_empty() {
        return Some(details.join(" "));
    }
    body.get("message")
        .and_then(text)
        .or_else(|| body.get("error").and_then(text))
}

/// Checks in the order to show them: failed, running, passed, then the rest; by name within.
pub(crate) fn sort_checks(checks: &mut [Check]) {
    let rank = |check: &Check| match check.state {
        Some(CheckState::Failure) => 0,
        Some(CheckState::Pending) => 1,
        Some(CheckState::Success) => 2,
        Some(CheckState::Cancelled) => 3,
        None => 4,
    };
    checks.sort_by(|a, b| {
        rank(a)
            .cmp(&rank(b))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
}

/// Publish a release for `tag` (already on the remote) on the repository's site, titled
/// `title`, described by `notes` (Markdown). Returns its page.
pub async fn publish_release(
    path: &Path,
    tag: String,
    title: String,
    notes: String,
) -> Result<String> {
    if tag.trim().is_empty() || tag.starts_with('-') {
        return Err("Choose the tag to publish.".into());
    }
    let title = if title.trim().is_empty() {
        tag.clone()
    } else {
        title.trim().to_owned()
    };
    match site_of(path).await? {
        Site::GitHub {
            full_name, token, ..
        } => {
            let token = token.ok_or("Sign in to GitHub first (Settings, GitHub).")?;
            let response = crate::github::client()?
                .post(crate::github::url(&format!("/repos/{full_name}/releases")))
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .bearer_auth(&token)
                .json(&serde_json::json!({ "tag_name": tag, "name": title, "body": notes }))
                .send()
                .await
                .map_err(|e| format!("Couldn't reach GitHub ({e})"))?;
            let status = response.status();
            let answer: serde_json::Value = response.json().await.unwrap_or_default();
            if !status.is_success() {
                let message = error_message(&answer).unwrap_or_else(|| status.to_string());
                return Err(match status.as_u16() {
                    422 if message.contains("already_exists")
                        || message.contains("already exists") =>
                    {
                        format!("{tag} already has a release on GitHub.").into()
                    }
                    422 => format!("GitHub didn't publish it ({message}). Is {tag} pushed?").into(),
                    401 => "GitHub didn't accept the token git keeps: sign in again in Settings."
                        .into(),
                    _ => format!("GitHub didn't publish it: {message}").into(),
                });
            }
            Ok(answer["html_url"].as_str().unwrap_or_default().to_owned())
        }
        Site::GitLab { project, token } => {
            let token = token.ok_or(
                "Git has no token for this GitLab server yet: push or fetch once to sign in.",
            )?;
            crate::gitlab::publish_release(&project, &token, &tag, &title, &notes).await
        }
        Site::Forgejo { repo, .. } => Err(format!(
            "Tributary can't publish releases on {} yet: publish it there.",
            repo.site()
        )
        .into()),
        Site::Bitbucket { .. } => {
            Err("Bitbucket has no releases: the tag is all there is to it.".into())
        }
    }
}

#[cfg(test)]
mod tests;
