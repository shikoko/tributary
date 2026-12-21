//! A Forgejo server (Codeberg, or another) as a repository's site (see `site`): its pull
//! requests and reviews, with the sign-in git keeps for the server.

use std::path::Path;

use crate::error::Result;
use crate::forgejo::{Repo, needs_sign_in, pulls};
use crate::git::Credential;
use crate::github::{Forge, PullRequest};
use crate::issues::Issue;
use crate::requests::{NewRequest, RecentRequest, RequestChange, RequestDetails};
use crate::reviews::{Conversation, MergeRequestOptions, ReviewVerdict};
use crate::site::{IssueSite, RepoSite};

mod checks;

/// A repository on a Forgejo server.
pub(crate) struct ForgejoSite {
    pub(crate) repo: Repo,
    pub(crate) sign_in: Option<Credential>,
}

impl ForgejoSite {
    /// The sign-in, or what to say when git keeps none.
    fn needs_sign_in(&self) -> Result<Credential> {
        needs_sign_in(&self.repo, self.sign_in.clone())
    }
}

impl RepoSite for ForgejoSite {
    fn name(&self) -> String {
        self.repo.site()
    }

    fn forge(&self) -> Forge {
        Forge::Forgejo
    }

    fn remote(&self) -> &str {
        &self.repo.remote
    }

    fn signed_in(&self) -> bool {
        self.sign_in.is_some()
    }

    async fn details(&self, _: &Path, number: u64) -> Result<RequestDetails> {
        pulls::details(&self.repo, self.sign_in.as_ref(), number).await
    }

    async fn create(&self, request: &NewRequest) -> Result<PullRequest> {
        pulls::create(&self.repo, &self.needs_sign_in()?, request).await
    }

    async fn change(&self, _: u64, _: RequestChange) -> Result<String> {
        Err(format!(
            "Tributary can't change pull requests on {} yet: change it there.",
            self.repo.site()
        )
        .into())
    }

    async fn recent(&self) -> Result<Vec<RecentRequest>> {
        Ok(Vec::new())
    }

    async fn publish_release(&self, _: &str, _: &str, _: &str) -> Result<String> {
        Err(format!(
            "Tributary can't publish releases on {} yet: publish it there.",
            self.repo.site()
        )
        .into())
    }

    async fn conversation(&self, number: u64) -> Result<Conversation> {
        pulls::conversation(&self.repo, self.sign_in.as_ref(), number).await
    }

    async fn comment(&self, number: u64, body: &str, _: Option<&str>) -> Result<String> {
        // Forgejo's conversation has no threads: a reply is a comment of its own.
        pulls::comment(&self.repo, &self.needs_sign_in()?, number, body).await
    }

    async fn review(&self, number: u64, verdict: ReviewVerdict, body: &str) -> Result<String> {
        pulls::review(&self.repo, &self.needs_sign_in()?, number, verdict, body).await
    }

    async fn merge(&self, number: u64, options: &MergeRequestOptions) -> Result<String> {
        pulls::merge(&self.repo, &self.needs_sign_in()?, number, options).await
    }
}

impl IssueSite for ForgejoSite {
    async fn issues(&self, numbers: &[u64]) -> Result<Vec<Issue>> {
        crate::forgejo::issues::issues(&self.repo, self.sign_in.as_ref(), numbers).await
    }

    async fn assigned(&self) -> Result<Vec<Issue>> {
        let sign_in = self.sign_in.as_ref().ok_or_else(|| {
            let site = self.repo.site();
            format!("Sign in to {site} (Settings, Accounts) to see the issues assigned to you.")
        })?;
        crate::forgejo::issues::assigned(&self.repo, sign_in).await
    }
}
