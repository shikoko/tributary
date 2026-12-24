//! GitLab's CI (see `site`): commits' latest pipelines, their jobs' logs, and running them
//! again.

use std::collections::HashMap;

use super::{GitLabSite, no_token};
use crate::ci::{Run, pipeline};
use crate::ci_log::{CheckLog, elsewhere, gitlab_job, gitlab_log};
use crate::error::Result;
use crate::github::CheckState;
use crate::requests::Check;
use crate::said::said;
use crate::site::CheckSite;

impl CheckSite for GitLabSite {
    fn most_commits(&self) -> usize {
        usize::MAX
    }

    async fn commit_states(&self, ids: &[String]) -> Result<HashMap<String, CheckState>> {
        let token = self.token.as_deref();
        let states = crate::gitlab::ci::commit_states(&self.project, token, ids).await;
        Ok(states.into_iter().collect())
    }

    /// None: it's the page of the commit's latest pipeline, which only asking for the
    /// pipeline finds.
    fn checks_page(&self, _: &str) -> Option<String> {
        None
    }

    async fn commit_checks(&self, id: &str) -> Result<(Vec<Check>, Option<String>)> {
        let (pipeline, jobs) =
            crate::gitlab::ci::commit_checks(&self.project, self.token.as_deref(), id).await;
        Ok((jobs, pipeline))
    }

    async fn commit_runs(&self, id: &str) -> Result<(Vec<Run>, Vec<Check>, Option<String>)> {
        let (url, jobs) =
            crate::gitlab::ci::pipeline_jobs(&self.project, self.token.as_deref(), id)
                .await
                .unwrap_or_default();
        let runs = if jobs.is_empty() {
            Vec::new()
        } else {
            vec![pipeline(url.clone(), jobs)]
        };
        Ok((runs, Vec::new(), url))
    }

    async fn runs_again(&self) -> bool {
        self.token.is_some()
    }

    async fn rerun_failed(&self, id: &str) -> Result<String> {
        let token = self.token(no_token)?;
        let rerun = crate::gitlab::ci::retry_pipeline(&self.project, token, id).await?;
        Ok(rerun.said(false))
    }

    async fn check_log(&self, url: &str) -> Result<CheckLog> {
        let Some(job) = gitlab_job(url, &self.project.host) else {
            return Ok(elsewhere("GitLab CI"));
        };
        let trace = crate::gitlab::ci::job_trace(&self.project, self.token.as_deref(), job).await?;
        let Some(trace) = trace else {
            return Ok(CheckLog {
                missing: Some(if self.token.is_some() {
                    "GitLab didn't give its log.".to_owned()
                } else {
                    "Push or fetch once to sign in to GitLab, to see its log.".to_owned()
                }),
                ..CheckLog::default()
            });
        };
        let (steps, step, lines, cut) = gitlab_log(&trace);
        Ok(CheckLog {
            missing: lines.is_empty().then(|| "Its log is empty.".to_owned()),
            steps,
            step,
            lines,
            cut,
            can_rerun: self.token.is_some(),
            ..CheckLog::default()
        })
    }

    async fn rerun_job(&self, url: &str) -> Result<String> {
        let job = gitlab_job(url, &self.project.host)
            .ok_or_else(|| said!("failed.thatIsntAGitLabJob"))?;
        let token = self.token(no_token)?;
        crate::gitlab::ci::retry_job(&self.project, token, job).await?;
        Ok("Running the job again".to_owned())
    }
}
