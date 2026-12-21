//! Bitbucket Cloud as a repository's site (see `site`): its pull requests and reviews, with
//! the sign-in git keeps for its API (an Atlassian account's email and an API token).

use std::path::Path;

use crate::bitbucket::{Repo, needs_sign_in, pulls};
use crate::error::Result;
use crate::git::Credential;
use crate::github::{Forge, PullRequest};
use crate::issues::Issue;
use crate::requests::{NewRequest, RecentRequest, RequestChange, RequestDetails};
use crate::reviews::{Conversation, MergeRequestOptions, ReviewVerdict};
use crate::site::{IssueSite, RepoSite};

mod checks;

/// A repository on Bitbucket Cloud.
pub(crate) struct BitbucketSite {
    pub(crate) repo: Repo,
    pub(crate) sign_in: Option<Credential>,
}

impl BitbucketSite {
    /// The sign-in, or what to say when git keeps none.
    pub(crate) fn needs_sign_in(&self) -> Result<Credential> {
        needs_sign_in(self.sign_in.clone())
    }
}

impl RepoSite for BitbucketSite {
    fn name(&self) -> String {
        crate::bitbucket::SITE.to_owned()
    }

    fn forge(&self) -> Forge {
        Forge::Bitbucket
    }

    fn remote(&self) -> &str {
        &self.repo.remote
    }

    fn signed_in(&self) -> bool {
        self.sign_in.is_some()
    }

    async fn details(&self, path: &Path, number: u64) -> Result<RequestDetails> {
        pulls::details(&self.repo, self.sign_in.as_ref(), number, path).await
    }

    async fn create(&self, request: &NewRequest) -> Result<PullRequest> {
        pulls::create(&self.repo, &self.needs_sign_in()?, request).await
    }

    async fn change(&self, number: u64, change: RequestChange) -> Result<String> {
        pulls::change(&self.repo, &self.needs_sign_in()?, number, change).await
    }

    async fn recent(&self) -> Result<Vec<RecentRequest>> {
        Ok(pulls::recent(&self.repo, self.sign_in.as_ref()).await)
    }

    async fn publish_release(&self, _: &str, _: &str, _: &str) -> Result<String> {
        Err("Bitbucket has no releases: the tag is all there is to it.".into())
    }

    async fn conversation(&self, number: u64) -> Result<Conversation> {
        pulls::conversation(&self.repo, self.sign_in.as_ref(), number).await
    }

    async fn comment(&self, number: u64, body: &str, thread: Option<&str>) -> Result<String> {
        pulls::comment(&self.repo, &self.needs_sign_in()?, number, body, thread).await
    }

    async fn review(&self, number: u64, verdict: ReviewVerdict, body: &str) -> Result<String> {
        pulls::review(&self.repo, &self.needs_sign_in()?, number, verdict, body).await
    }

    async fn merge(&self, number: u64, options: &MergeRequestOptions) -> Result<String> {
        pulls::merge(&self.repo, &self.needs_sign_in()?, number, options).await
    }
}

/// Bitbucket's own issues are mostly turned off for Jira: they aren't read.
impl IssueSite for BitbucketSite {
    async fn issues(&self, _: &[u64]) -> Result<Vec<Issue>> {
        Ok(Vec::new())
    }

    async fn assigned(&self) -> Result<Vec<Issue>> {
        Err(
            "Tributary doesn't read Bitbucket's issues: pick Jira in the repository's settings."
                .into(),
        )
    }
}
