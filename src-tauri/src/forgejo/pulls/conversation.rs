//! A pull request's conversation on a Forgejo server: its comments (those on lines of its
//! changes are in `lines`) and reviews, and commenting on and reviewing it.

use serde::Deserialize;
use serde_json::json;

use super::super::{RawUser, Repo, get, get_json, request, send, unreachable};
use super::details::{RawReview, reviews_of, verdict};
use super::lines::{on_lines, reply};
use super::merging::{RawMergeSettings, merge_methods};
use crate::error::Result;
use crate::git::Credential;
use crate::github::client;
use crate::requests::ReviewState;
use crate::reviews::{Comment, Conversation, ReviewVerdict, in_threads};

#[derive(Deserialize)]
pub(super) struct RawComment {
    id: u64,
    user: Option<RawUser>,
    #[serde(default)]
    body: String,
    created_at: String,
}

/// The conversation's comments, the reviews that say something, and the comments on `lines`
/// with their answers, oldest first.
pub(super) fn conversation_comments(
    comments: Vec<RawComment>,
    reviews: Vec<RawReview>,
    lines: Vec<Comment>,
) -> Vec<Comment> {
    let comment = |id: String, author: Option<RawUser>, body: String, created: String| Comment {
        id,
        author: author.map(|user| user.login).unwrap_or_default(),
        body,
        created,
        review: None,
        path: None,
        line: None,
        side: None,
        outdated: false,
        hunk: None,
        // Only comments on lines have threads: an answer to another is a comment of its own.
        thread: None,
        reply: false,
    };
    let mut all: Vec<Comment> = comments
        .into_iter()
        .map(|raw| comment(raw.id.to_string(), raw.user, raw.body, raw.created_at))
        .collect();
    for review in reviews {
        let state = verdict(&review).filter(|state| *state != ReviewState::Requested);
        let (Some(state), Some(created)) = (state, review.submitted_at.clone()) else {
            continue;
        };
        // An approval says something even without words; a comment only with them.
        if review.body.trim().is_empty() && state == ReviewState::Commented {
            continue;
        }
        let mut entry = comment(
            format!("review-{}", review.id),
            review.user,
            review.body,
            created,
        );
        entry.review = Some(state);
        all.push(entry);
    }
    all.extend(lines);
    in_threads(all)
}

/// Pull request `number`'s conversation: its comments and reviews.
pub(crate) async fn conversation(
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> Result<Conversation> {
    let client = client()?;
    let response = get(
        &client,
        repo,
        &format!("{}/issues/{number}/comments?limit=100", repo.api()),
        sign_in,
    )
    .await?;
    if !response.status().is_success() {
        return Err(format!(
            "{} didn't show the comments ({}).",
            repo.site(),
            response.status()
        )
        .into());
    }
    let comments: Vec<RawComment> = response.json().await.unwrap_or_default();
    let reviews = reviews_of(&client, repo, sign_in, number).await;
    let lines = on_lines(&client, repo, sign_in, number, &reviews).await?;
    let you = match sign_in {
        Some(sign_in) => request(
            &client,
            reqwest::Method::GET,
            &format!("{}/user", repo.root()),
            Some(sign_in),
        )
        .send()
        .await
        .map_err(|e| unreachable(repo, &e))?
        .json::<RawUser>()
        .await
        .ok()
        .map(|user| user.login),
        None => None,
    };
    let settings: RawMergeSettings = get_json(&client, repo, &repo.api(), sign_in)
        .await
        .unwrap_or_default();
    Ok(Conversation {
        comments: conversation_comments(comments, reviews, lines),
        you,
        merge_methods: merge_methods(&settings),
        can_request_changes: true,
        tasks: Vec::new(),
    })
}

/// Comment on pull request `number`, or answer a comment on its lines (`thread`).
pub(crate) async fn comment(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    body: &str,
    thread: Option<&str>,
) -> Result<String> {
    if let Some(thread) = thread {
        return reply(repo, sign_in, number, body, thread).await;
    }
    send(
        repo,
        sign_in,
        reqwest::Method::POST,
        &format!("{}/issues/{number}/comments", repo.api()),
        json!({ "body": body }),
        "comment on it",
    )
    .await?;
    Ok("Commented".to_owned())
}

/// Review pull request `number`: approve it, ask for changes, or comment.
pub(crate) async fn review(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    verdict: ReviewVerdict,
    body: &str,
) -> Result<String> {
    let (event, done) = match verdict {
        ReviewVerdict::Approve => ("APPROVED", format!("Approved #{number}")),
        ReviewVerdict::RequestChanges => {
            ("REQUEST_CHANGES", format!("Asked for changes to #{number}"))
        }
        ReviewVerdict::Comment => ("COMMENT", "Commented".to_owned()),
    };
    send(
        repo,
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pulls/{number}/reviews", repo.api()),
        json!({ "event": event, "body": body }),
        "review it",
    )
    .await?;
    Ok(done)
}
