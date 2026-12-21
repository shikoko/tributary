//! A Forgejo server's CI (see `site`): commits' statuses, as a list. Its runs, their jobs'
//! logs and running them again aren't in Tributary yet: its pages have them.

use std::collections::HashMap;

use super::ForgejoSite;
use crate::ci::{MOST_WITHOUT_TOKEN, Run};
use crate::ci_log::CheckLog;
use crate::error::Result;
use crate::github::CheckState;
use crate::requests::Check;
use crate::site::CheckSite;

impl CheckSite for ForgejoSite {
    fn most_commits(&self) -> usize {
        if self.sign_in.is_some() {
            usize::MAX
        } else {
            MOST_WITHOUT_TOKEN
        }
    }

    async fn commit_states(&self, ids: &[String]) -> Result<HashMap<String, CheckState>> {
        let states =
            crate::forgejo::ci::commit_states(&self.repo, self.sign_in.as_ref(), ids).await;
        Ok(states.into_iter().collect())
    }

    fn checks_page(&self, id: &str) -> Option<String> {
        Some(format!(
            "{}/{}/commit/{id}",
            self.repo.base, self.repo.full_name
        ))
    }

    async fn commit_checks(&self, id: &str) -> Result<(Vec<Check>, Option<String>)> {
        let client = crate::github::client()?;
        let checks =
            crate::forgejo::ci::commit_checks(&client, &self.repo, self.sign_in.as_ref(), id).await;
        Ok((checks, self.checks_page(id)))
    }

    /// Its checks as a list: Forgejo's runs, with their jobs' order, come later.
    async fn commit_runs(&self, id: &str) -> Result<(Vec<Run>, Vec<Check>, Option<String>)> {
        let (checks, page) = self.commit_checks(id).await?;
        Ok((Vec::new(), checks, page))
    }

    fn runs_again(&self) -> bool {
        // Running Forgejo's jobs again isn't in Tributary yet.
        false
    }

    async fn rerun_failed(&self, _: &str) -> Result<String> {
        Err(format!(
            "Tributary can't run {}'s jobs again yet: run them there.",
            self.repo.site()
        )
        .into())
    }

    /// Forgejo's job logs come later: its page has them.
    async fn check_log(&self, _: &str) -> Result<CheckLog> {
        Ok(CheckLog {
            missing: Some(format!(
                "Its log is on {}: open it there.",
                self.repo.site()
            )),
            ..CheckLog::default()
        })
    }

    async fn rerun_job(&self, _: &str) -> Result<String> {
        Err(format!(
            "Tributary can't run {}'s jobs again yet: run it there.",
            self.repo.site()
        )
        .into())
    }
}
