//! A Forgejo server's CI (see `site`): commits' statuses, as a list, why a job of its Actions
//! failed, and running jobs again.

use std::collections::HashMap;

use super::ForgejoSite;
use crate::ci::{MOST_WITHOUT_TOKEN, Run};
use crate::ci_log::CheckLog;
use crate::error::Result;
use crate::forgejo::actions;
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

    async fn runs_again(&self) -> bool {
        actions::runs_again(&self.repo, self.sign_in.as_ref()).await
    }

    /// Only its own Actions' jobs can be run again from here, not other services' checks.
    fn runs_again_check(&self, check: &Check) -> bool {
        actions::is_job(&self.repo, check)
    }

    async fn rerun_failed(&self, id: &str) -> Result<String> {
        let rerun = actions::rerun_failed(&self.repo, &self.needs_sign_in()?, id).await?;
        Ok(rerun.said(false))
    }

    async fn check_log(&self, url: &str) -> Result<CheckLog> {
        actions::log(&self.repo, self.sign_in.as_ref(), url).await
    }

    async fn rerun_job(&self, url: &str) -> Result<String> {
        actions::rerun(&self.repo, &self.needs_sign_in()?, url).await
    }
}
