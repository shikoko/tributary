//! Opening a request on its site, and changing an open one: draft or not, reviewers and
//! auto-merge (see `requests`).

use std::path::Path;

use serde::Deserialize;
use ts_rs::TS;

use super::NewRequest;
use crate::error::Result;
use crate::github::PullRequest;
use crate::said::said;
use crate::site::{RepoSite, on_site, site_of};

/// Open a pull (or merge) request.
pub async fn create_request(path: &Path, request: NewRequest) -> Result<PullRequest> {
    if request.title.trim().is_empty() {
        return Err(said!("failed.giveItATitle").into());
    }
    if request.branch == request.base {
        return Err(said!("failed.chooseAnotherBranchToMergeItInto").into());
    }
    let site = site_of(path).await?;
    on_site!(&site, site => site.create(&request).await)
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
    let site = site_of(path).await?;
    on_site!(&site, site => site.change(number, change).await)
}
