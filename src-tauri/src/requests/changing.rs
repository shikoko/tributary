//! Opening a request on its site, and changing an open one: draft or not, reviewers and
//! auto-merge (see `requests`).

use std::path::Path;

use serde::Deserialize;
use ts_rs::TS;

use super::{NewRequest, Site, site_of};
use crate::error::Result;
use crate::github::PullRequest;

/// Open a pull (or merge) request.
pub async fn create_request(path: &Path, request: NewRequest) -> Result<PullRequest> {
    if request.title.trim().is_empty() {
        return Err("Give it a title.".into());
    }
    if request.branch == request.base {
        return Err("Choose another branch to merge it into.".into());
    }
    match site_of(path).await? {
        Site::GitHub {
            remote,
            full_name,
            token,
        } => {
            let token = token
                .ok_or("Sign in to GitHub first (Settings, GitHub), or open it in the browser.")?;
            crate::github::pulls::create(&remote, &full_name, &token, &request).await
        }
        Site::GitLab { project, token } => {
            let token = token.ok_or(
                "Git has no token for this GitLab server yet: push or fetch once to sign in, or open it in the browser.",
            )?;
            crate::gitlab::create(&project, &token, &request).await
        }
        Site::Forgejo { repo, sign_in } => {
            let sign_in = crate::forgejo::needs_sign_in(&repo, sign_in)?;
            crate::forgejo::pulls::create(&repo, &sign_in, &request).await
        }
        Site::Bitbucket { repo, sign_in } => {
            let sign_in = crate::bitbucket::needs_sign_in(sign_in)?;
            crate::bitbucket::pulls::create(&repo, &sign_in, &request).await
        }
    }
}

/// A change to an open request, from its view.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RequestChange {
    /// Ready for review (false), or back to a draft (true).
    Draft { draft: bool },
    /// Ask these people (`maya`, or `@maya`) and teams (`@org/team`, GitHub) to review it.
    Reviewers { reviewers: Vec<String> },
    /// Merge by itself once its checks pass, with `method` ("merge", "squash", "rebase"),
    /// or not any more.
    AutoMerge {
        on: bool,
        #[ts(optional = nullable)]
        #[serde(default)]
        method: Option<String>,
    },
}

/// Change request `number`: draft or not, more reviewers, or auto-merge.
pub async fn change_request(path: &Path, number: u64, change: RequestChange) -> Result<String> {
    match site_of(path).await? {
        Site::GitHub {
            full_name, token, ..
        } => {
            let token = token.ok_or("Sign in to GitHub first (Settings, Accounts).")?;
            crate::github::controls::change(&full_name, &token, number, change).await
        }
        Site::GitLab { project, token } => {
            let token = token.ok_or(
                "Git has no token for this GitLab server yet: push or fetch once to sign in.",
            )?;
            crate::gitlab::controls::change(&project, &token, number, change).await
        }
        Site::Forgejo { repo, .. } => Err(format!(
            "Tributary can't change pull requests on {} yet: change it there.",
            repo.site()
        )
        .into()),
        Site::Bitbucket { repo, sign_in } => {
            let sign_in = crate::bitbucket::needs_sign_in(sign_in)?;
            crate::bitbucket::pulls::change(&repo, &sign_in, number, change).await
        }
    }
}
