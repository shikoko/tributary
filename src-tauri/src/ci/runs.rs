//! A commit's CI run by run, with its jobs in groups (see `ci`).

use std::collections::HashMap;
use std::path::Path;
use std::time::Instant;

use crate::bitbucket::site::BitbucketSite;
use crate::error::Result;
use crate::forgejo::site::ForgejoSite;
use crate::github::site::GitHubSite;
use crate::github::{CheckState, Forge};
use crate::gitlab::site::GitLabSite;
use crate::requests::Check;
use crate::site::{Site, site_of};

use super::{CommitRuns, Job, JobGroup, KNOWN, Run, checks_page, summary};

/// Commit `id`'s CI run by run (its GitHub Actions workflow runs, or its latest GitLab
/// pipeline), with its jobs in groups and which group waits for which.
pub async fn commit_runs(path: &Path, id: String) -> Result<CommitRuns> {
    let site = site_of(path).await?;
    let (runs, others, signed_in, name, forge, url) = match &site {
        Site::GitHub(GitHubSite {
            full_name, token, ..
        }) => {
            let client = crate::github::client()?;
            let token = token.as_deref();
            let (runs, suites) =
                crate::github::runs::commit_runs(&client, full_name, token, &id).await;
            // The commit's other checks: other apps', and commit statuses.
            let others = crate::github::pulls::commit_checks(&client, full_name, token, &id)
                .await
                .into_iter()
                .filter(|check| check.suite.is_none_or(|suite| !suites.contains(&suite)))
                .collect();
            (
                runs,
                others,
                token.is_some(),
                "GitHub".to_owned(),
                Forge::GitHub,
                checks_page(&site, &id),
            )
        }
        Site::GitLab(GitLabSite { project, token }) => {
            let (url, jobs) = crate::gitlab::ci::pipeline_jobs(project, token.as_deref(), &id)
                .await
                .unwrap_or_default();
            let runs = if jobs.is_empty() {
                Vec::new()
            } else {
                vec![pipeline(url.clone(), jobs)]
            };
            let name = "GitLab".to_owned();
            (runs, Vec::new(), token.is_some(), name, Forge::GitLab, url)
        }
        // Its checks as a list: Forgejo's runs, with their jobs' order, come later.
        Site::Forgejo(ForgejoSite { repo, sign_in }) => {
            let client = crate::github::client()?;
            let others =
                crate::forgejo::ci::commit_checks(&client, repo, sign_in.as_ref(), &id).await;
            (
                Vec::new(),
                others,
                false,
                repo.site(),
                Forge::Forgejo,
                checks_page(&site, &id),
            )
        }
        // Its pipelines with their steps, and other servers' builds as a list.
        Site::Bitbucket(BitbucketSite { repo, sign_in }) => {
            let client = crate::bitbucket::client()?;
            let runs =
                crate::bitbucket::pipelines::commit_runs(&client, repo, sign_in.as_ref(), &id)
                    .await;
            let checks =
                crate::bitbucket::ci::commit_checks(&client, repo, sign_in.as_ref(), &id).await;
            // A pipeline's own status says what its run does, once its run is read.
            let others = checks
                .into_iter()
                .filter(|check| {
                    runs.is_empty() || !crate::bitbucket::pipelines::from_pipelines(check)
                })
                .collect();
            (
                runs,
                others,
                sign_in.is_some(),
                crate::bitbucket::SITE.to_owned(),
                Forge::Bitbucket,
                checks_page(&site, &id),
            )
        }
    };
    let states: Vec<Check> = runs
        .iter()
        .flat_map(|run| run.groups.iter().flat_map(|group| &group.jobs))
        .map(|job| Check {
            name: job.name.clone(),
            state: job.state,
            ..Check::default()
        })
        .chain(others.iter().cloned())
        .collect();
    // What's seen here is the latest: the dot follows it.
    if let Some(state) = summary(&states) {
        let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
        known.get_or_insert_with(HashMap::new).insert(
            (path.to_string_lossy().into_owned(), id.clone()),
            (Instant::now(), Some(state)),
        );
    }
    let can_rerun = signed_in
        && states.iter().any(|check| {
            matches!(
                check.state,
                Some(CheckState::Failure | CheckState::Cancelled)
            )
        });
    Ok(CommitRuns {
        runs,
        others,
        can_rerun,
        signed_in,
        site: name,
        forge,
        url,
    })
}

/// A GitLab pipeline as a run: a group for each stage, in order, each waiting for the one
/// before (as stages do).
pub(crate) fn pipeline(url: Option<String>, jobs: Vec<Check>) -> Run {
    let mut groups: Vec<JobGroup> = Vec::new();
    for check in jobs {
        let stage = check.workflow.clone().unwrap_or_else(|| "jobs".into());
        if groups.last().is_none_or(|group| group.key != stage) {
            let needs = groups
                .last()
                .map(|group| vec![group.key.clone()])
                .unwrap_or_default();
            groups.push(JobGroup {
                key: stage.clone(),
                name: stage,
                needs,
                matrix: true,
                jobs: Vec::new(),
            });
        }
        if let Some(group) = groups.last_mut() {
            group.jobs.push(Job {
                name: check.name,
                state: check.state,
                url: check.url,
                started_at: check.started_at,
                finished_at: check.finished_at,
                steps_done: 0,
                steps: 0,
                step: None,
                why: None,
            });
        }
    }
    let states: Vec<Check> = groups
        .iter()
        .flat_map(|group| &group.jobs)
        .map(|job| Check {
            state: job.state,
            ..Check::default()
        })
        .collect();
    let starts = groups
        .iter()
        .flat_map(|group| &group.jobs)
        .filter_map(|job| job.started_at.clone());
    let state = summary(&states);
    let finished = state != Some(CheckState::Pending);
    Run {
        name: "Pipeline".into(),
        trigger: None,
        url,
        state,
        started_at: starts.clone().min(),
        finished_at: groups
            .iter()
            .flat_map(|group| &group.jobs)
            .filter_map(|job| job.finished_at.clone())
            .max()
            .filter(|_| finished),
        groups,
    }
}
