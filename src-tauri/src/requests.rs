//! Pull requests (GitHub) and merge requests (GitLab) in the app: what's needed to open
//! one for a branch, opening it, and one request's details: its description, reviews,
//! checks and whether it can be merged. The sites are asked with the token git keeps for
//! them, as for the badges on the branch labels.

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::Result;
use crate::github::{CheckState, Forge};
use crate::said::said;
use crate::site::{RepoSite, on_site, site_of};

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

/// One request's details: description, reviews, checks, and whether it can be merged.
pub async fn request_details(path: &Path, number: u64) -> Result<RequestDetails> {
    let site = site_of(path).await?;
    on_site!(&site, site => site.details(path, number).await)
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
        return Err(said!("failed.chooseTheTagToPublish").into());
    }
    let title = if title.trim().is_empty() {
        tag.clone()
    } else {
        title.trim().to_owned()
    };
    let site = site_of(path).await?;
    on_site!(&site, site => site.publish_release(&tag, &title, &notes).await)
}

#[cfg(test)]
mod tests;
