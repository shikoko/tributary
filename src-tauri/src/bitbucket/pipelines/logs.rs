//! The log of a pipeline's step (see `pipelines`).

use super::{encoded_uuid, pipeline, pipeline_in, steps};
use crate::bitbucket::{Repo, get_file};
use crate::ci_log::{CheckLog, bitbucket_log};
use crate::error::Result;
use crate::git::Credential;
use crate::github::CheckState;
use crate::said::said;

/// The failed step of the pipeline (or the one) `url` points to: its commands as steps, and
/// the end of its log from the command that failed.
pub(crate) async fn step_log(
    repo: &Repo,
    sign_in: Option<&Credential>,
    url: &str,
) -> Result<CheckLog> {
    let Some((build, wanted)) = pipeline_in(url, repo) else {
        return Ok(CheckLog {
            missing: Some(
                "This build wasn't run by Bitbucket Pipelines, so its log is on its own page."
                    .to_owned(),
            ),
            ..CheckLog::default()
        });
    };
    let client = crate::bitbucket::client()?;
    let pipeline = pipeline(&client, repo, sign_in, build).await?;
    let steps = steps(&client, repo, sign_in, &pipeline).await?;
    let step = match &wanted {
        Some(uuid) => steps
            .iter()
            .find(|step| step.uuid.eq_ignore_ascii_case(uuid)),
        None => [CheckState::Failure, CheckState::Cancelled]
            .into_iter()
            .find_map(|state| {
                steps
                    .iter()
                    .find(|step| step.state.check_state() == Some(state))
            }),
    }
    .or_else(|| steps.last())
    .ok_or_else(|| said!("failed.thatPipelineHasNoSteps"))?;
    let log_url = format!(
        "{}/pipelines/{}/steps/{}/log",
        repo.api(),
        encoded_uuid(&pipeline.uuid),
        encoded_uuid(&step.uuid)
    );
    let response = get_file(&client, &log_url, sign_in).await?;
    let can_rerun = sign_in.is_some();
    if !response.status().is_success() {
        let missing = if sign_in.is_some() {
            "Bitbucket didn't give its log: it may be too old to keep."
        } else {
            "Sign in to Bitbucket to see its log: Settings, Accounts."
        };
        return Ok(CheckLog {
            missing: Some(missing.to_owned()),
            can_rerun,
            ..CheckLog::default()
        });
    }
    let log = response
        .text()
        .await
        .map_err(|e| format!("Couldn't read the log ({e})"))?;
    let commands: Vec<String> = step
        .script_commands
        .iter()
        .map(|command| {
            if command.command.is_empty() {
                command.name.clone()
            } else {
                command.command.clone()
            }
        })
        .collect();
    let (steps, failed_step, lines, cut) = bitbucket_log(&log, &commands, step.state.check_state());
    Ok(CheckLog {
        missing: lines.is_empty().then(|| "Its log is empty.".to_owned()),
        steps,
        step: failed_step,
        lines,
        cut,
        can_rerun,
        ..CheckLog::default()
    })
}
