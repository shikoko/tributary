//! Running a failed pipeline again: a new pipeline for the same commit, branch and pipeline
//! of the file (see `pipelines`).

use serde_json::{Value, json};

use super::raw::{RawPipeline, pipeline_state};
use super::{commit_pipelines, latest, pipeline, pipeline_in, steps};
use crate::bitbucket::{Repo, send};
use crate::ci::{Rerun, failed_and_cancelled};
use crate::error::Result;
use crate::git::Credential;
use crate::said::said;

/// A pipeline's target, as Bitbucket takes it to run the pipeline again: as Bitbucket gave
/// it, without its links.
pub(super) fn target_to_send(target: &Value) -> Value {
    match target {
        Value::Object(fields) => Value::Object(
            fields
                .iter()
                .filter(|(key, _)| *key != "links")
                .map(|(key, value)| (key.clone(), target_to_send(value)))
                .collect(),
        ),
        other => other.clone(),
    }
}

/// Run `pipeline` again: a new pipeline for the same commit, branch and pipeline of the file.
async fn run_again(repo: &Repo, sign_in: &Credential, pipeline: &RawPipeline) -> Result<u64> {
    let sent = send(
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pipelines/", repo.api()),
        json!({ "target": target_to_send(&pipeline.target) }),
        &format!("run pipeline #{} again", pipeline.build_number),
    )
    .await?;
    Ok(sent.body["build_number"].as_u64().unwrap_or_default())
}

/// Run commit `id`'s failed (or stopped) pipelines again, the newest of each pipeline of the
/// file; what that ran.
pub(crate) async fn rerun_failed(repo: &Repo, sign_in: &Credential, id: &str) -> Result<Rerun> {
    let client = crate::bitbucket::client()?;
    let pipelines = latest(commit_pipelines(&client, repo, Some(sign_in), id).await?);
    let mut rerun = Rerun::default();
    for pipeline in &pipelines {
        let steps = if pipeline.state.said() {
            Vec::new()
        } else {
            steps(&client, repo, Some(sign_in), pipeline).await?
        };
        let (failed, cancelled) = failed_and_cancelled([pipeline_state(pipeline, &steps)]);
        if failed || cancelled {
            run_again(repo, sign_in, pipeline).await?;
            rerun.add(failed, cancelled);
        }
    }
    Ok(rerun)
}

/// Run the pipeline `url` (a step's page, or a pipeline's) is part of again; its new number.
pub(crate) async fn rerun_pipeline_of(repo: &Repo, sign_in: &Credential, url: &str) -> Result<u64> {
    let (build, _) =
        pipeline_in(url, repo).ok_or_else(|| said!("failed.thatIsntAStepOfABitbucketPipeline"))?;
    let client = crate::bitbucket::client()?;
    let pipeline = pipeline(&client, repo, Some(sign_in), build).await?;
    run_again(repo, sign_in, &pipeline).await
}
