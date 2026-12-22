//! GitHub's CI (see `site`): checks and commit statuses, GitHub Actions' workflow runs, their
//! jobs' logs, and running them again.

use std::collections::HashMap;

use super::GitHubSite;
use crate::ci::{MOST_WITHOUT_TOKEN, Run, summary};
use crate::ci_log::{CheckLog, elsewhere, github_job, github_lines, seconds, stopped_at};
use crate::error::Result;
use crate::github::CheckState;
use crate::requests::Check;
use crate::said::{Said, said};
use crate::site::CheckSite;

/// What's said when running jobs again needs a sign-in GitHub doesn't have yet.
fn sign_in() -> Said {
    said!("failed.signInToSiteFirst", site = "GitHub")
}

impl CheckSite for GitHubSite {
    fn most_commits(&self) -> usize {
        // Without a token, each commit is a request of its own.
        if self.token.is_some() {
            usize::MAX
        } else {
            MOST_WITHOUT_TOKEN
        }
    }

    async fn commit_states(&self, ids: &[String]) -> Result<HashMap<String, CheckState>> {
        if let Some(token) = &self.token {
            return Ok(crate::github::ci::commit_states(&self.full_name, token, ids).await);
        }
        let client = crate::github::client()?;
        let mut found = HashMap::new();
        for id in ids {
            let checks =
                crate::github::pulls::commit_checks(&client, &self.full_name, None, id).await;
            if let Some(state) = summary(&checks) {
                found.insert(id.clone(), state);
            }
        }
        Ok(found)
    }

    fn checks_page(&self, id: &str) -> Option<String> {
        Some(format!(
            "https://{}/{}/commit/{id}/checks",
            crate::github::HOST,
            self.full_name
        ))
    }

    async fn commit_checks(&self, id: &str) -> Result<(Vec<Check>, Option<String>)> {
        let client = crate::github::client()?;
        let token = self.token.as_deref();
        let checks = crate::github::pulls::commit_checks(&client, &self.full_name, token, id).await;
        Ok((checks, self.checks_page(id)))
    }

    async fn commit_runs(&self, id: &str) -> Result<(Vec<Run>, Vec<Check>, Option<String>)> {
        let client = crate::github::client()?;
        let token = self.token.as_deref();
        let (runs, suites) =
            crate::github::runs::commit_runs(&client, &self.full_name, token, id).await;
        // The commit's other checks: other apps', and commit statuses.
        let others = crate::github::pulls::commit_checks(&client, &self.full_name, token, id)
            .await
            .into_iter()
            .filter(|check| check.suite.is_none_or(|suite| !suites.contains(&suite)))
            .collect();
        Ok((runs, others, self.checks_page(id)))
    }

    async fn runs_again(&self) -> bool {
        self.token.is_some()
    }

    async fn rerun_failed(&self, id: &str) -> Result<String> {
        let token = self.token.as_deref().ok_or_else(sign_in)?;
        let rerun = crate::github::ci::rerun_failed(&self.full_name, token, id).await?;
        Ok(rerun.said(false))
    }

    async fn check_log(&self, url: &str) -> Result<CheckLog> {
        let Some(job) = github_job(url, &self.full_name) else {
            return Ok(elsewhere("GitHub Actions"));
        };
        let token = self.token.as_deref();
        let (steps, log) = crate::github::ci::job_log(&self.full_name, token, job).await?;
        let failed = stopped_at(&steps);
        let window = failed.and_then(|step| {
            Some((
                seconds(step.started_at.as_deref()?)?,
                seconds(step.finished_at.as_deref()?)?,
            ))
        });
        let step = failed.map(|step| step.name.clone());
        let (lines, cut) = log
            .as_deref()
            .map(|log| github_lines(log, window))
            .unwrap_or_default();
        let missing = match (&log, token.is_some()) {
            // No machine took it (GitHub had none free): it has no steps, nor a log.
            (None, _) if steps.is_empty() => Some("It never started, so it has no log.".to_owned()),
            (None, false) => {
                Some("Sign in to GitHub to see its log: Settings, Accounts.".to_owned())
            }
            (None, true) => {
                Some("GitHub didn't give its log: it may be too old to keep.".to_owned())
            }
            (Some(_), _) if lines.is_empty() => Some("Its log is empty.".to_owned()),
            _ => None,
        };
        Ok(CheckLog {
            steps,
            step,
            lines,
            cut,
            missing,
            can_rerun: token.is_some(),
            ..CheckLog::default()
        })
    }

    async fn rerun_job(&self, url: &str) -> Result<String> {
        let job = github_job(url, &self.full_name)
            .ok_or_else(|| said!("failed.thatIsntAGitHubActionsJob"))?;
        let token = self.token.as_deref().ok_or_else(sign_in)?;
        crate::github::ci::rerun_job(&self.full_name, token, job).await?;
        Ok("Running the job again".to_owned())
    }
}
