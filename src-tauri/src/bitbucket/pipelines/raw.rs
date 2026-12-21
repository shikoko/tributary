//! Pipelines and steps as Bitbucket's API gives them, and what state they're in (see
//! `pipelines`).

use serde::Deserialize;
use serde_json::Value;

use crate::bitbucket::RawName;
use crate::github::CheckState;

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawPipeline {
    pub(super) uuid: String,
    pub(super) build_number: u64,
    pub(super) state: RawState,
    #[serde(default)]
    pub(super) created_on: Option<String>,
    #[serde(default)]
    pub(super) completed_on: Option<String>,
    /// What it ran for: a branch (or tag) and which pipeline of the file, or a pull request.
    #[serde(default)]
    pub(super) target: Value,
    /// "PUSH", "MANUAL", "SCHEDULE", "PULLREQUEST"…
    #[serde(default)]
    pub(super) trigger: Option<RawName>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawState {
    /// "PENDING", "IN_PROGRESS" or "COMPLETED".
    pub(super) name: String,
    /// When completed: "SUCCESSFUL", "FAILED", "ERROR", "STOPPED", "EXPIRED" or "NOT_RUN";
    /// none yet for a moment after a pipeline is marked completed.
    #[serde(default)]
    pub(super) result: Option<RawName>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawStep {
    pub(super) uuid: String,
    #[serde(default)]
    pub(super) name: Option<String>,
    pub(super) state: RawState,
    #[serde(default)]
    pub(super) started_on: Option<String>,
    #[serde(default)]
    pub(super) completed_on: Option<String>,
    #[serde(default)]
    pub(super) trigger: Option<RawType>,
    /// The commands of its `script`, in order.
    #[serde(default)]
    pub(super) script_commands: Vec<RawCommand>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawType {
    #[serde(rename = "type", default)]
    pub(super) kind: String,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawCommand {
    #[serde(default)]
    pub(super) name: String,
    #[serde(default)]
    pub(super) command: String,
}

impl RawState {
    pub(super) fn result(&self) -> Option<&str> {
        self.result.as_ref().map(|result| result.name.as_str())
    }

    /// How it went, as a check's state: None when it didn't run. Completed without a result
    /// yet, it's still Pending; with one that isn't known here, Cancelled.
    pub(super) fn check_state(&self) -> Option<CheckState> {
        match self.name.as_str() {
            "COMPLETED" => match self.result() {
                Some("SUCCESSFUL") => Some(CheckState::Success),
                Some("FAILED" | "ERROR") => Some(CheckState::Failure),
                Some("NOT_RUN") => None,
                Some(_) => Some(CheckState::Cancelled),
                None => Some(CheckState::Pending),
            },
            _ => Some(CheckState::Pending),
        }
    }

    /// Whether it's completed without a result yet.
    pub(super) fn ending(&self) -> bool {
        self.name == "COMPLETED" && self.result.is_none()
    }

    /// Whether it says how it went: false when it's completed without a result, or with one
    /// that isn't known here.
    pub(super) fn said(&self) -> bool {
        self.name != "COMPLETED"
            || matches!(
                self.result(),
                Some("SUCCESSFUL" | "FAILED" | "ERROR" | "STOPPED" | "EXPIRED" | "NOT_RUN")
            )
    }
}

/// How `pipeline` went, as a check's state: by its own result, or by its `steps` when that
/// doesn't say. Bitbucket marks a pipeline completed a moment before it gives the result,
/// and a pipeline read then isn't one that was stopped: a step that failed made it fail.
pub(super) fn pipeline_state(pipeline: &RawPipeline, steps: &[RawStep]) -> Option<CheckState> {
    if pipeline.state.said() {
        return pipeline.state.check_state();
    }
    // As `ci::summary` puts a list of checks: failed if any did, running if any are.
    let states: Vec<Option<CheckState>> =
        steps.iter().map(|step| step.state.check_state()).collect();
    [
        CheckState::Failure,
        CheckState::Pending,
        CheckState::Cancelled,
        CheckState::Success,
    ]
    .into_iter()
    .find(|state| states.contains(&Some(*state)))
    .or(Some(CheckState::Pending))
}

impl RawStep {
    pub(super) fn manual(&self) -> bool {
        self.trigger
            .as_ref()
            .is_some_and(|trigger| trigger.kind.ends_with("manual"))
    }
}
