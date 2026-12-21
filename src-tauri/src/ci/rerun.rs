//! Running a commit's failed and cancelled checks again (see `ci`).

use std::path::Path;

use crate::bitbucket::site::BitbucketSite;
use crate::error::Result;
use crate::forgejo::site::ForgejoSite;
use crate::github::CheckState;
use crate::github::site::GitHubSite;
use crate::gitlab::site::GitLabSite;
use crate::site::{Site, site_of};

use super::forget;

/// What running a commit's checks again ran: whether any had failed, whether any were
/// cancelled, and how many runs (GitHub workflow runs, GitLab pipelines, Bitbucket
/// pipelines) that was.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Rerun {
    pub failed: bool,
    pub cancelled: bool,
    pub runs: usize,
}

impl Rerun {
    /// Counts a run whose jobs (or steps) had failed, been cancelled, or both.
    pub(crate) fn add(&mut self, failed: bool, cancelled: bool) {
        if failed || cancelled {
            self.failed |= failed;
            self.cancelled |= cancelled;
            self.runs += 1;
        }
    }

    /// What it ran, in words, for a toast: jobs on GitHub and GitLab, whole pipelines on
    /// Bitbucket (`pipelines`), which can't run one step again.
    pub(crate) fn said(self, pipelines: bool) -> String {
        let which = match (self.failed, self.cancelled) {
            (true, true) => "failed and cancelled",
            (false, true) => "cancelled",
            _ => "failed",
        };
        match (self.runs, pipelines) {
            (0, _) => "There was nothing to run again".to_owned(),
            (1, false) => format!("Running the {which} jobs again"),
            (n, false) => format!("Running the {which} jobs of {n} workflows again"),
            (1, true) => format!("Running the {which} pipeline again"),
            (n, true) => format!("Running the {n} {which} pipelines again"),
        }
    }
}

/// Whether any of these jobs' (or pipelines') states is a failure, and whether any was
/// cancelled: what running them again would run.
pub(crate) fn failed_and_cancelled(
    states: impl IntoIterator<Item = Option<CheckState>>,
) -> (bool, bool) {
    states
        .into_iter()
        .fold((false, false), |(failed, cancelled), state| {
            (
                failed || state == Some(CheckState::Failure),
                cancelled || state == Some(CheckState::Cancelled),
            )
        })
}

/// Run commit `id`'s failed and cancelled checks again.
pub async fn rerun_failed(path: &Path, id: String) -> Result<String> {
    if id.len() != 40 || !id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("That isn't a commit.".into());
    }
    let (rerun, pipelines) = match site_of(path).await? {
        Site::GitHub(GitHubSite {
            full_name, token, ..
        }) => {
            let token = token.ok_or("Sign in to GitHub first (Settings, Accounts).")?;
            (
                crate::github::ci::rerun_failed(&full_name, &token, &id).await?,
                false,
            )
        }
        Site::GitLab(GitLabSite { project, token }) => {
            let token = token.ok_or(
                "Git has no token for this GitLab server yet: push or fetch once to sign in.",
            )?;
            (
                crate::gitlab::ci::retry_pipeline(&project, &token, &id).await?,
                false,
            )
        }
        Site::Forgejo(ForgejoSite { repo, .. }) => {
            return Err(format!(
                "Tributary can't run {}'s jobs again yet: run them there.",
                repo.site()
            )
            .into());
        }
        Site::Bitbucket(BitbucketSite { repo, sign_in }) => {
            let sign_in = crate::bitbucket::needs_sign_in(sign_in)?;
            (
                crate::bitbucket::pipelines::rerun_failed(&repo, &sign_in, &id).await?,
                true,
            )
        }
    };
    forget(path, &id);
    Ok(rerun.said(pipelines))
}
