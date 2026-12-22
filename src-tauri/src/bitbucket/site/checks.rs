//! Bitbucket's CI (see `site`): Pipelines' runs with their steps, other servers' builds as a
//! list, steps' logs, and running pipelines again.

use std::collections::HashMap;

use super::BitbucketSite;
use crate::bitbucket::pipelines;
use crate::ci::Run;
use crate::ci_log::CheckLog;
use crate::error::Result;
use crate::github::CheckState;
use crate::requests::Check;
use crate::site::CheckSite;

impl CheckSite for BitbucketSite {
    /// Bitbucket allows few requests: the newest commits only.
    fn most_commits(&self) -> usize {
        crate::bitbucket::ci::most_commits(self.sign_in.is_some())
    }

    async fn commit_states(&self, ids: &[String]) -> Result<HashMap<String, CheckState>> {
        let states =
            crate::bitbucket::ci::commit_states(&self.repo, self.sign_in.as_ref(), ids).await;
        Ok(states.into_iter().collect())
    }

    fn checks_page(&self, id: &str) -> Option<String> {
        Some(format!("{}/commits/{id}", self.repo.page()))
    }

    async fn commit_checks(&self, id: &str) -> Result<(Vec<Check>, Option<String>)> {
        let client = crate::bitbucket::client()?;
        let checks =
            crate::bitbucket::ci::commit_checks(&client, &self.repo, self.sign_in.as_ref(), id)
                .await;
        Ok((checks, self.checks_page(id)))
    }

    /// Its pipelines with their steps, and other servers' builds as a list.
    async fn commit_runs(&self, id: &str) -> Result<(Vec<Run>, Vec<Check>, Option<String>)> {
        let client = crate::bitbucket::client()?;
        let sign_in = self.sign_in.as_ref();
        let runs = pipelines::commit_runs(&client, &self.repo, sign_in, id).await;
        let checks = crate::bitbucket::ci::commit_checks(&client, &self.repo, sign_in, id).await;
        // A pipeline's own status says what its run does, once its run is read.
        let others = checks
            .into_iter()
            .filter(|check| runs.is_empty() || !pipelines::from_pipelines(check))
            .collect();
        Ok((runs, others, self.checks_page(id)))
    }

    async fn runs_again(&self) -> bool {
        self.sign_in.is_some()
    }

    /// Only Pipelines' builds can be run again from here, not other servers'.
    fn runs_again_check(&self, check: &Check) -> bool {
        pipelines::from_pipelines(check)
    }

    async fn rerun_failed(&self, id: &str) -> Result<String> {
        let rerun = pipelines::rerun_failed(&self.repo, &self.needs_sign_in()?, id).await?;
        Ok(rerun.said(true))
    }

    async fn check_log(&self, url: &str) -> Result<CheckLog> {
        pipelines::step_log(&self.repo, self.sign_in.as_ref(), url).await
    }

    /// Bitbucket runs a whole pipeline again, not one step.
    async fn rerun_job(&self, url: &str) -> Result<String> {
        let build = pipelines::rerun_pipeline_of(&self.repo, &self.needs_sign_in()?, url).await?;
        Ok(if build > 0 {
            format!("Running the pipeline again, as #{build}")
        } else {
            "Running the pipeline again".to_owned()
        })
    }
}
