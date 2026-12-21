//! A repository's recent pull and merge requests, for Team activity (see `requests`).

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use crate::error::Result;
use crate::site::{RepoSite, on_site, site_of};

/// A pull or merge request, for Team activity's figures.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RecentRequest {
    pub number: u64,
    pub title: String,
    /// Its author's login.
    pub author: String,
    pub draft: bool,
    /// When it was opened, merged and closed (RFC 3339).
    pub created: String,
    pub merged: Option<String>,
    pub closed: Option<String>,
}

/// The repository's pull requests (or merge requests) most recently updated, up to 100:
/// enough for a month of most teams. Empty when the site can't be reached.
pub async fn recent_requests(path: &Path) -> Result<Vec<RecentRequest>> {
    let site = site_of(path).await?;
    on_site!(&site, site => site.recent().await)
}
