//! Changing a Bitbucket pull request: making it a draft or ready for review, asking more
//! people to review it, and commenting on, approving or asking for changes to it.

use std::collections::HashSet;

use serde::Deserialize;
use serde_json::{Value, json};

use super::reviewer_uuids;
use crate::bitbucket::{RawUser, Repo, client, explain, get, send};
use crate::error::Result;
use crate::git::Credential;
use crate::requests::RequestChange;
use crate::reviews::ReviewVerdict;

const NO_AUTO_MERGE: &str =
    "Bitbucket can't merge a pull request by itself once its builds pass: merge it when they have.";

/// What a pull request is changed from: Bitbucket's PUT needs its title.
#[derive(Deserialize)]
struct RawEditable {
    title: String,
    #[serde(default)]
    reviewers: Vec<RawUser>,
    #[serde(default)]
    author: Option<RawUser>,
}

/// Change pull request `number`: back to a draft or ready for review, or more people asked to
/// review it. Bitbucket can't merge one by itself once its builds pass.
pub(crate) async fn change(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    change: RequestChange,
) -> Result<String> {
    if let RequestChange::AutoMerge { .. } = change {
        return Err(NO_AUTO_MERGE.into());
    }
    let client = client()?;
    let url = format!("{}/pullrequests/{number}", repo.api());
    let response = get(
        &client,
        &format!("{url}?fields=title,reviewers.uuid,author.uuid"),
        Some(sign_in),
    )
    .await?;
    let status = response.status();
    if !status.is_success() {
        let body: Value = response.json().await.unwrap_or_default();
        return Err(explain(status, &body, "change it", true));
    }
    let current: RawEditable = response
        .json()
        .await
        .map_err(|e| format!("Couldn't read Bitbucket's answer ({e})"))?;
    match change {
        RequestChange::Draft { draft } => {
            send(
                sign_in,
                reqwest::Method::PUT,
                &url,
                json!({ "title": current.title, "draft": draft }),
                if draft {
                    "make it a draft"
                } else {
                    "mark it ready for review"
                },
            )
            .await?;
            Ok(if draft {
                format!("#{number} is a draft again")
            } else {
                format!("#{number} is ready for review")
            })
        }
        RequestChange::Reviewers { reviewers } => {
            let author = current.author.and_then(|author| author.uuid);
            let found = reviewer_uuids(&client, repo, sign_in, &reviewers).await?;
            let asked: Vec<String> = found
                .into_iter()
                .filter(|uuid| Some(uuid) != author.as_ref())
                .collect();
            if asked.is_empty() {
                return Err(
                    "Name someone to ask (not the pull request's author), like maya.".into(),
                );
            }
            // Those already asked stay: Bitbucket takes the whole list.
            let mut uuids: Vec<String> = current
                .reviewers
                .into_iter()
                .filter_map(|reviewer| reviewer.uuid)
                .collect();
            let mut seen: HashSet<String> = uuids.iter().cloned().collect();
            uuids.extend(
                asked
                    .iter()
                    .filter(|uuid| seen.insert((*uuid).clone()))
                    .cloned(),
            );
            send(
                sign_in,
                reqwest::Method::PUT,
                &url,
                json!({
                    "title": current.title,
                    "reviewers": uuids.iter().map(|uuid| json!({ "uuid": uuid })).collect::<Vec<_>>(),
                }),
                "ask them to review it",
            )
            .await?;
            let names: Vec<String> = reviewers
                .iter()
                .map(|name| name.trim().trim_start_matches('@').to_owned())
                .filter(|name| !name.is_empty())
                .collect();
            Ok(format!(
                "Asked {} to review #{number}",
                crate::bitbucket::listed(&names)
            ))
        }
        RequestChange::AutoMerge { .. } => Err(NO_AUTO_MERGE.into()),
    }
}

/// Comment on pull request `number`, or reply in a thread (`thread`, its first comment).
pub(crate) async fn comment(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    body: &str,
    thread: Option<&str>,
) -> Result<String> {
    let mut payload = json!({ "content": { "raw": body } });
    if let Some(parent) = thread.and_then(|thread| thread.parse::<u64>().ok()) {
        payload["parent"] = json!({ "id": parent });
    }
    send(
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pullrequests/{number}/comments", repo.api()),
        payload,
        if thread.is_some() {
            "reply"
        } else {
            "comment on it"
        },
    )
    .await?;
    Ok(if thread.is_some() {
        "Replied"
    } else {
        "Commented"
    }
    .to_owned())
}

/// Review pull request `number`: approve it or ask for changes (with what's written as a
/// comment, when something is), or only comment.
pub(crate) async fn review(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    verdict: ReviewVerdict,
    body: &str,
) -> Result<String> {
    let (path, doing, done) = match verdict {
        ReviewVerdict::Approve => ("approve", "approve it", format!("Approved #{number}")),
        ReviewVerdict::RequestChanges => (
            "request-changes",
            "ask for changes",
            format!("Asked for changes to #{number}"),
        ),
        ReviewVerdict::Comment => {
            return comment(repo, sign_in, number, body, None).await;
        }
    };
    send(
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pullrequests/{number}/{path}", repo.api()),
        Value::Null,
        doing,
    )
    .await?;
    if !body.trim().is_empty() {
        comment(repo, sign_in, number, body, None)
            .await
            .map_err(|e| format!("{done}, but: {e}"))?;
    }
    Ok(done)
}
