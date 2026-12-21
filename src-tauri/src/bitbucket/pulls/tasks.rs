//! A Bitbucket pull request's tasks: listing them, and ticking one off or on.

use serde::Deserialize;
use serde_json::json;

use crate::bitbucket::{RawUser, Repo, send};
use crate::error::Result;
use crate::git::Credential;
use crate::reviews::Task;

#[derive(Deserialize)]
pub(super) struct RawPullTask {
    id: u64,
    /// "RESOLVED" or "UNRESOLVED".
    #[serde(default)]
    state: String,
    content: RawPullTaskContent,
    #[serde(default)]
    created_on: String,
    #[serde(default)]
    creator: Option<RawUser>,
    #[serde(default)]
    comment: Option<RawCommentId>,
    #[serde(default)]
    resolved_by: Option<RawUser>,
}

#[derive(Deserialize)]
struct RawPullTaskContent {
    #[serde(default)]
    raw: String,
}

#[derive(Deserialize)]
struct RawCommentId {
    id: u64,
}

fn task_from(raw: RawPullTask) -> Task {
    let done = raw.state == "RESOLVED";
    Task {
        id: raw.id,
        text: raw.content.raw.trim().to_owned(),
        done,
        author: raw.creator.as_ref().map(RawUser::name),
        created: raw.created_on,
        comment: raw.comment.map(|comment| comment.id.to_string()),
        done_by: raw.resolved_by.as_ref().filter(|_| done).map(RawUser::name),
    }
}

/// A pull request's tasks, the oldest first (Bitbucket lists the newest first).
pub(super) fn tasks_from(raw: Vec<RawPullTask>) -> Vec<Task> {
    let mut tasks: Vec<Task> = raw.into_iter().map(task_from).collect();
    tasks.sort_by(|a, b| a.created.cmp(&b.created).then(a.id.cmp(&b.id)));
    tasks
}

/// Tick task `task` of pull request `number` off (`done`), or mark it not done again.
pub(crate) async fn set_task(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    task: u64,
    done: bool,
) -> Result<Task> {
    let sent = send(
        sign_in,
        reqwest::Method::PUT,
        &format!("{}/pullrequests/{number}/tasks/{task}", repo.api()),
        json!({ "state": if done { "RESOLVED" } else { "UNRESOLVED" } }),
        if done {
            "tick the task off"
        } else {
            "mark the task not done"
        },
    )
    .await?;
    let raw: RawPullTask = serde_json::from_value(sent.body)
        .map_err(|e| format!("Couldn't read Bitbucket's answer ({e})"))?;
    Ok(task_from(raw))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bitbucket::Page;

    #[test]
    fn lists_a_pull_requests_tasks_oldest_first() {
        // A pull request's tasks, as Bitbucket gave them (names changed): the newest first,
        // five made with it, one a bot made on a comment.
        let page: Page<RawPullTask> =
            serde_json::from_str(include_str!("../../../tests/bitbucket/tasks.json"))
                .unwrap_or_else(|e| panic!("{e}"));
        let tasks = tasks_from(page.values);
        assert_eq!(tasks.len(), 6);
        assert_eq!(
            (tasks[0].id, tasks[0].text.as_str(), tasks[0].done),
            (
                2003311184,
                "Update docs (if any functionality changed) [allow-automerge]",
                false
            )
        );
        assert_eq!(
            (tasks[0].author.as_deref(), tasks[0].comment.as_deref()),
            (None, None)
        );
        let bots = &tasks[5];
        assert_eq!(bots.author.as_deref(), Some("studio-review-bot"));
        assert_eq!(bots.comment.as_deref(), Some("2013938448"));
        assert!(
            bots.text
                .starts_with("Verify if the visual changes are intended\n")
        );

        // One ticked off says who did.
        let done = task_from(
            serde_json::from_value(json!({
                "id": 7, "state": "RESOLVED", "content": {"raw": " Rename the export button "},
                "created_on": "2026-12-01T10:00:00+00:00",
                "creator": {"display_name": "Maya Chen"},
                "resolved_by": {"display_name": "Theo Park"},
            }))
            .unwrap_or_else(|e| panic!("{e}")),
        );
        assert_eq!(
            (
                done.text.as_str(),
                done.done,
                done.done_by.as_deref(),
                done.author.as_deref()
            ),
            (
                "Rename the export button",
                true,
                Some("Theo Park"),
                Some("Maya Chen")
            )
        );
    }
}
