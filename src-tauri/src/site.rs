//! A repository's site: GitHub, GitLab, a Forgejo server or Bitbucket. Each has a module of
//! its own that implements [`RepoSite`] (`github/site.rs`, `gitlab/site.rs`, `forgejo/site.rs`
//! and `bitbucket/site.rs`): what Tributary does there, with the sign-in git keeps for it.
//! [`CheckSite`] and [`IssueSite`] are its CI and its issues. Code that works on any site
//! finds the repository's with [`site_of`] and asks it through [`on_site!`], so a new site
//! is mostly a new module.

use std::collections::HashMap;
use std::path::Path;

use crate::bitbucket::site::BitbucketSite;
use crate::ci::Run;
use crate::ci_log::CheckLog;
use crate::error::{Error, Result};
use crate::forgejo::site::ForgejoSite;
use crate::github::site::GitHubSite;
use crate::github::{CheckState, Forge, PullRequest};
use crate::gitlab::site::GitLabSite;
use crate::issues::Issue;
use crate::requests::{Check, NewRequest, RecentRequest, RequestChange, RequestDetails};
use crate::reviews::{Conversation, MergeRequestOptions, ReviewVerdict};
use crate::said::said;

/// A repository's site, with the sign-in git keeps for it.
pub(crate) enum Site {
    GitHub(GitHubSite),
    GitLab(GitLabSite),
    /// Codeberg, or another Forgejo server.
    Forgejo(ForgejoSite),
    /// Bitbucket Cloud, with the sign-in git keeps for its API (an Atlassian account's email
    /// and an API token).
    Bitbucket(BitbucketSite),
}

/// `$body`, with `$one` bound to the site in `$site` (a [`Site`], or a reference to one) as
/// its own type, which implements [`RepoSite`].
macro_rules! on_site {
    ($site:expr, $one:ident => $body:expr) => {
        match $site {
            $crate::site::Site::GitHub($one) => $body,
            $crate::site::Site::GitLab($one) => $body,
            $crate::site::Site::Forgejo($one) => $body,
            $crate::site::Site::Bitbucket($one) => $body,
        }
    };
}
pub(crate) use on_site;

/// What Tributary does on a site, for one repository there.
pub(crate) trait RepoSite {
    /// Its name as people know it: "GitHub", "GitLab", the Forgejo server's ("Codeberg"),
    /// "Bitbucket".
    fn name(&self) -> String;
    fn forge(&self) -> Forge;
    /// The repository's remote on it, like "origin".
    fn remote(&self) -> &str;
    /// Whether git keeps a sign-in for it.
    fn signed_in(&self) -> bool;

    /// Pull (or merge) request `number`: description, reviews, checks, and whether it can be
    /// merged. `path` is the repository's folder.
    async fn details(&self, path: &Path, number: u64) -> Result<RequestDetails>;
    /// Open a request (its title and branches are checked already).
    async fn create(&self, request: &NewRequest) -> Result<PullRequest>;
    /// Draft or not, more reviewers, or auto-merge, for request `number`.
    async fn change(&self, number: u64, change: RequestChange) -> Result<String>;
    /// The requests most recently updated, for Team activity: empty when it can't be reached.
    async fn recent(&self) -> Result<Vec<RecentRequest>>;
    /// A release for `tag`, with `title` and `notes`: where it's shown.
    async fn publish_release(&self, tag: &str, title: &str, notes: &str) -> Result<String>;

    /// Request `number`'s comments, and what can be done with it.
    async fn conversation(&self, number: u64) -> Result<Conversation>;
    /// A comment on request `number`, or a reply in `thread`.
    async fn comment(&self, number: u64, body: &str, thread: Option<&str>) -> Result<String>;
    /// A review of request `number`: approving, asking for changes, or a comment.
    async fn review(&self, number: u64, verdict: ReviewVerdict, body: &str) -> Result<String>;
    /// Merge request `number`.
    async fn merge(&self, number: u64, options: &MergeRequestOptions) -> Result<String>;
}

/// A site's CI, for one repository there: commits' checks (or jobs), their runs and logs,
/// and running them again.
pub(crate) trait CheckSite {
    /// The most commits to ask about at once: fewer without a sign-in, where each may be a
    /// request of its own, or where the site allows few.
    fn most_commits(&self) -> usize;
    /// Each of these commits' overall state, for the ones that have CI.
    async fn commit_states(&self, ids: &[String]) -> Result<HashMap<String, CheckState>>;
    /// Where commit `id`'s checks are on the site, when a page lists them.
    fn checks_page(&self, id: &str) -> Option<String>;
    /// Commit `id`'s checks, and the page that has them.
    async fn commit_checks(&self, id: &str) -> Result<(Vec<Check>, Option<String>)>;
    /// Commit `id`'s CI run by run with its jobs in groups, its other checks as a list, and
    /// the page that has them.
    async fn commit_runs(&self, id: &str) -> Result<(Vec<Run>, Vec<Check>, Option<String>)>;
    /// Whether Tributary can run the site's jobs again here (signed in, on a site where it
    /// knows how, and whose version can).
    async fn runs_again(&self) -> bool;
    /// Whether `check` is one Tributary runs again, when it runs the site's jobs again.
    fn runs_again_check(&self, _check: &Check) -> bool {
        true
    }
    /// Run commit `id`'s failed and cancelled checks again; says what it ran.
    async fn rerun_failed(&self, id: &str) -> Result<String>;
    /// Check `url`'s job: its steps, and the end of the log of the step it stopped at.
    async fn check_log(&self, url: &str) -> Result<CheckLog>;
    /// Run check `url`'s job again; says what it ran.
    async fn rerun_job(&self, url: &str) -> Result<String>;
}

/// A site's own issues, for one repository there.
pub(crate) trait IssueSite {
    /// Issues `numbers`, the ones that can be found.
    async fn issues(&self, numbers: &[u64]) -> Result<Vec<Issue>>;
    /// The open issues assigned to you, most recently updated first.
    async fn assigned(&self) -> Result<Vec<Issue>>;
}

impl Site {
    /// Whether git keeps a sign-in for the site.
    pub(crate) fn signed_in(&self) -> bool {
        on_site!(self, site => site.signed_in())
    }
}

/// The repository's site (GitHub, then GitLab, then a Forgejo server, then Bitbucket, like
/// the badges), with the sign-in git keeps for it.
pub(crate) fn site(path: &Path) -> Result<Site> {
    use crate::accounts::repo_sign_in;
    if let Some((remote, full_name)) = crate::github::github_repository(path)? {
        let token =
            repo_sign_in(path, &remote, crate::github::HOST).map(|sign_in| sign_in.password);
        return Ok(Site::GitHub(GitHubSite {
            remote,
            full_name,
            token,
        }));
    }
    if let Some(project) = crate::gitlab::gitlab_project(path)? {
        let token =
            repo_sign_in(path, &project.remote, &project.host).map(|sign_in| sign_in.password);
        return Ok(Site::GitLab(GitLabSite { project, token }));
    }
    if let Some(repo) = crate::forgejo::forgejo_repo(path)? {
        let sign_in = crate::forgejo::stored_sign_in(path, &repo);
        return Ok(Site::Forgejo(ForgejoSite { repo, sign_in }));
    }
    if let Some(repo) = crate::bitbucket::bitbucket_repo(path)? {
        let sign_in = crate::bitbucket::stored_sign_in(path);
        return Ok(Site::Bitbucket(BitbucketSite { repo, sign_in }));
    }
    Err(said!("failed.thisRepositoryIsntOnASite").into())
}

/// The repository's site (see [`site`]).
pub(crate) async fn site_of(path: &Path) -> Result<Site> {
    // A remote on a server not known yet may be on one that runs Forgejo: ask it first.
    crate::forgejo::servers::recognize(path).await;
    let path = path.to_owned();
    tauri::async_runtime::spawn_blocking(move || site(&path))
        .await
        .map_err(|e| Error::Message(e.to_string()))?
}
