//! GitLab as a repository's site (see `site`): its merge requests, reviews and releases,
//! with the token git keeps for the GitLab server.

use std::path::Path;

use crate::error::Result;
use crate::github::{Forge, PullRequest};
use crate::gitlab::Project;
use crate::issues::Issue;
use crate::requests::{NewRequest, RecentRequest, RequestChange, RequestDetails};
use crate::reviews::{Conversation, MergeRequestOptions, ReviewVerdict};
use crate::site::{IssueSite, RepoSite};

mod checks;

/// What's said when something needs a token git doesn't keep for the server yet.
const NO_TOKEN: &str =
    "Git has no token for this GitLab server yet: push or fetch once to sign in.";
/// The same, for something that can be done on GitLab's own page instead.
const SIGN_IN: &str = "Git has no token for this GitLab server yet: push or fetch once to sign in, or open it on GitLab.";

/// A project on gitlab.com or another GitLab server.
pub(crate) struct GitLabSite {
    pub(crate) project: Project,
    pub(crate) token: Option<String>,
}

impl GitLabSite {
    fn token(&self, missing: &'static str) -> Result<&str> {
        self.token.as_deref().ok_or_else(|| missing.into())
    }
}

impl RepoSite for GitLabSite {
    fn name(&self) -> String {
        "GitLab".to_owned()
    }

    fn forge(&self) -> Forge {
        Forge::GitLab
    }

    fn remote(&self) -> &str {
        &self.project.remote
    }

    fn signed_in(&self) -> bool {
        self.token.is_some()
    }

    async fn details(&self, _: &Path, number: u64) -> Result<RequestDetails> {
        crate::gitlab::details(&self.project, self.token.as_deref(), number).await
    }

    async fn create(&self, request: &NewRequest) -> Result<PullRequest> {
        let token = self.token(
            "Git has no token for this GitLab server yet: push or fetch once to sign in, or open it in the browser.",
        )?;
        crate::gitlab::create(&self.project, token, request).await
    }

    async fn change(&self, number: u64, change: RequestChange) -> Result<String> {
        crate::gitlab::controls::change(&self.project, self.token(NO_TOKEN)?, number, change).await
    }

    async fn recent(&self) -> Result<Vec<RecentRequest>> {
        crate::gitlab::recent_requests(&self.project, self.token.as_deref()).await
    }

    async fn publish_release(&self, tag: &str, title: &str, notes: &str) -> Result<String> {
        let token = self.token(NO_TOKEN)?;
        crate::gitlab::publish_release(&self.project, token, tag, title, notes).await
    }

    async fn conversation(&self, number: u64) -> Result<Conversation> {
        crate::gitlab::reviews::conversation(&self.project, self.token.as_deref(), number).await
    }

    async fn comment(&self, number: u64, body: &str, thread: Option<&str>) -> Result<String> {
        let token = self.token(SIGN_IN)?;
        crate::gitlab::reviews::comment(&self.project, token, number, body, thread).await
    }

    async fn review(&self, number: u64, verdict: ReviewVerdict, body: &str) -> Result<String> {
        let token = self.token(SIGN_IN)?;
        crate::gitlab::reviews::review(&self.project, token, number, verdict, body).await
    }

    async fn merge(&self, number: u64, options: &MergeRequestOptions) -> Result<String> {
        let token = self.token(SIGN_IN)?;
        crate::gitlab::reviews::merge(&self.project, token, number, options).await
    }
}

impl IssueSite for GitLabSite {
    async fn issues(&self, numbers: &[u64]) -> Result<Vec<Issue>> {
        crate::gitlab::issues::issues(&self.project, self.token.as_deref(), numbers).await
    }

    async fn assigned(&self) -> Result<Vec<Issue>> {
        crate::gitlab::issues::assigned(&self.project, self.token(NO_TOKEN)?).await
    }
}
