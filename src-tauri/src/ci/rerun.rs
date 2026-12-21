//! Running a commit's failed and cancelled checks again (see `ci`).

use std::path::Path;

use crate::error::Result;
use crate::github::CheckState;
use crate::said::said;
use crate::site::{CheckSite, on_site, site_of};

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
        return Err(said!("failed.thatIsntACommit").into());
    }
    let site = site_of(path).await?;
    let said = on_site!(&site, site => site.rerun_failed(&id).await)?;
    forget(path, &id);
    Ok(said)
}
