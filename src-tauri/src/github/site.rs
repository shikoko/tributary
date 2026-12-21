//! GitHub as a repository's site (see `site`): its pull requests, reviews and releases, with
//! the token git keeps for github.com.

use std::path::Path;

use crate::error::Result;
use crate::github::{Forge, PullRequest};
use crate::issues::Issue;
use crate::requests::{NewRequest, RecentRequest, RequestChange, RequestDetails, error_message};
use crate::reviews::{Conversation, MergeRequestOptions, ReviewVerdict};
use crate::site::{IssueSite, RepoSite};

mod checks;

/// What's said when something needs a sign-in GitHub doesn't have yet.
const SIGN_IN: &str = "Sign in to GitHub first (Settings, Accounts), or open it on GitHub.";

/// A repository on GitHub.
pub(crate) struct GitHubSite {
    /// The remote it's on, like "origin".
    pub(crate) remote: String,
    /// "owner/name".
    pub(crate) full_name: String,
    pub(crate) token: Option<String>,
}

#[derive(serde::Deserialize)]
struct RawRecentPull {
    number: u64,
    title: String,
    user: Option<RawLogin>,
    #[serde(default)]
    draft: bool,
    created_at: String,
    merged_at: Option<String>,
    closed_at: Option<String>,
}

#[derive(serde::Deserialize)]
struct RawLogin {
    login: String,
}

impl RepoSite for GitHubSite {
    fn name(&self) -> String {
        "GitHub".to_owned()
    }

    fn forge(&self) -> Forge {
        Forge::GitHub
    }

    fn remote(&self) -> &str {
        &self.remote
    }

    fn signed_in(&self) -> bool {
        self.token.is_some()
    }

    async fn details(&self, _: &Path, number: u64) -> Result<RequestDetails> {
        crate::github::pulls::details(&self.full_name, self.token.as_deref(), number).await
    }

    async fn create(&self, request: &NewRequest) -> Result<PullRequest> {
        let token = self
            .token
            .as_deref()
            .ok_or("Sign in to GitHub first (Settings, GitHub), or open it in the browser.")?;
        crate::github::pulls::create(&self.remote, &self.full_name, token, request).await
    }

    async fn change(&self, number: u64, change: RequestChange) -> Result<String> {
        let token = self
            .token
            .as_deref()
            .ok_or("Sign in to GitHub first (Settings, Accounts).")?;
        crate::github::controls::change(&self.full_name, token, number, change).await
    }

    async fn recent(&self) -> Result<Vec<RecentRequest>> {
        let client = crate::github::client()?;
        let url = crate::github::url(&format!(
            "/repos/{}/pulls?state=all&sort=updated&direction=desc&per_page=100",
            self.full_name
        ));
        let response = crate::github::api_request(&client, url, self.token.as_deref())
            .send()
            .await
            .map_err(|e| format!("Couldn't reach GitHub ({e})"))?;
        if !response.status().is_success() {
            return Ok(Vec::new());
        }
        let pulls: Vec<RawRecentPull> = response
            .json()
            .await
            .map_err(|e| format!("Couldn't read the pull requests ({e})"))?;
        Ok(pulls
            .into_iter()
            .map(|pull| RecentRequest {
                number: pull.number,
                title: pull.title,
                author: pull.user.map(|user| user.login).unwrap_or_default(),
                draft: pull.draft,
                created: pull.created_at,
                merged: pull.merged_at,
                closed: pull.closed_at,
            })
            .collect())
    }

    async fn publish_release(&self, tag: &str, title: &str, notes: &str) -> Result<String> {
        let token = self
            .token
            .as_deref()
            .ok_or("Sign in to GitHub first (Settings, GitHub).")?;
        let response = crate::github::client()?
            .post(crate::github::url(&format!(
                "/repos/{}/releases",
                self.full_name
            )))
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .bearer_auth(token)
            .json(&serde_json::json!({ "tag_name": tag, "name": title, "body": notes }))
            .send()
            .await
            .map_err(|e| format!("Couldn't reach GitHub ({e})"))?;
        let status = response.status();
        let answer: serde_json::Value = response.json().await.unwrap_or_default();
        if !status.is_success() {
            let message = error_message(&answer).unwrap_or_else(|| status.to_string());
            return Err(match status.as_u16() {
                422 if message.contains("already_exists") || message.contains("already exists") => {
                    format!("{tag} already has a release on GitHub.").into()
                }
                422 => format!("GitHub didn't publish it ({message}). Is {tag} pushed?").into(),
                401 => {
                    "GitHub didn't accept the token git keeps: sign in again in Settings.".into()
                }
                _ => format!("GitHub didn't publish it: {message}").into(),
            });
        }
        Ok(answer["html_url"].as_str().unwrap_or_default().to_owned())
    }

    async fn conversation(&self, number: u64) -> Result<Conversation> {
        crate::github::reviews::conversation(&self.full_name, self.token.as_deref(), number).await
    }

    async fn comment(&self, number: u64, body: &str, thread: Option<&str>) -> Result<String> {
        let token = self.token.as_deref().ok_or(SIGN_IN)?;
        crate::github::reviews::comment(&self.full_name, token, number, body, thread).await
    }

    async fn review(&self, number: u64, verdict: ReviewVerdict, body: &str) -> Result<String> {
        let token = self.token.as_deref().ok_or(SIGN_IN)?;
        crate::github::reviews::review(&self.full_name, token, number, verdict, body).await
    }

    async fn merge(&self, number: u64, options: &MergeRequestOptions) -> Result<String> {
        let token = self.token.as_deref().ok_or(SIGN_IN)?;
        crate::github::reviews::merge(&self.full_name, token, number, options).await
    }
}

impl IssueSite for GitHubSite {
    async fn issues(&self, numbers: &[u64]) -> Result<Vec<Issue>> {
        crate::github::issues::issues(&self.full_name, self.token.as_deref(), numbers).await
    }

    async fn assigned(&self) -> Result<Vec<Issue>> {
        let token = self
            .token
            .as_deref()
            .ok_or("Sign in to GitHub (Settings, Accounts) to see the issues assigned to you.")?;
        crate::github::issues::assigned(&self.full_name, token).await
    }
}
