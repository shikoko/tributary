//! Pull requests on a Forgejo server: opening one, reading one in full (its reviews and
//! checks), its conversation, and commenting on, reviewing and merging it.

mod conversation;
mod merging;

use serde::Deserialize;
use serde_json::json;

use super::{RawBranch, RawPull, RawUser, Repo, from_repo, get, get_json, send};
use crate::error::Result;
use crate::git::Credential;
use crate::github::{Forge, PullRequest, client};
use crate::requests::{Mergeable, NewRequest, RequestDetails, RequestState, Review, ReviewState};

pub(crate) use conversation::{comment, conversation, review};
pub(crate) use merging::merge;

/// Forgejo marks drafts by their title: one starting like this.
const DRAFT: &str = "WIP: ";

/// `title`, marked a draft (when it isn't already).
fn draft_title(title: &str) -> String {
    let lower = title.to_lowercase();
    if lower.starts_with("wip:") || lower.starts_with("[wip]") {
        title.to_owned()
    } else {
        format!("{DRAFT}{title}")
    }
}

/// The people (`@maya`, or `maya`) and teams (`@org/team`) among `wanted`, by their names
/// on the server: (people, teams). Names that can't be one are left out.
fn reviewers(wanted: &[String]) -> (Vec<String>, Vec<String>) {
    let mut people = Vec::new();
    let mut teams = Vec::new();
    for name in wanted {
        let name = name.trim().trim_start_matches('@');
        let fits = |part: &str| {
            !part.is_empty()
                && part
                    .chars()
                    .all(|c| c.is_alphanumeric() || "._-".contains(c))
        };
        match name.split_once('/') {
            Some((org, team)) if fits(org) && fits(team) => teams.push(team.to_owned()),
            None if fits(name) => people.push(name.to_owned()),
            _ => {}
        }
    }
    (people, teams)
}

/// Open a pull request from `request.branch` into `request.base`, and ask for reviews.
pub(crate) async fn create(
    repo: &Repo,
    sign_in: &Credential,
    request: &NewRequest,
) -> Result<PullRequest> {
    let title = request.title.trim();
    let title = if request.draft {
        draft_title(title)
    } else {
        title.to_owned()
    };
    let answer = send(
        repo,
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pulls", repo.api()),
        json!({
            "head": request.branch,
            "base": request.base,
            "title": title,
            "body": request.body,
        }),
        "open it",
    )
    .await?;
    let raw: RawPull = serde_json::from_value(answer)
        .map_err(|e| format!("Couldn't read {}'s answer ({e})", repo.site()))?;
    let (pull, _) = from_repo(vec![raw], repo)
        .into_iter()
        .next()
        .ok_or_else(|| format!("{} opened it, but from another repository.", repo.site()))?;
    let (people, teams) = reviewers(&request.reviewers);
    if !people.is_empty() || !teams.is_empty() {
        send(
            repo,
            sign_in,
            reqwest::Method::POST,
            &format!("{}/pulls/{}/requested_reviewers", repo.api(), pull.number),
            json!({ "reviewers": people, "team_reviewers": teams }),
            "ask for the reviews",
        )
        .await
        .map_err(|e| format!("Opened #{}, but: {e}", pull.number))?;
    }
    Ok(pull)
}

#[derive(Deserialize)]
struct RawDetails {
    number: u64,
    title: String,
    html_url: String,
    #[serde(default)]
    body: Option<String>,
    state: String,
    #[serde(default)]
    merged: bool,
    #[serde(default)]
    draft: bool,
    user: Option<RawUser>,
    head: RawBranch,
    base: RawBranch,
    created_at: String,
    #[serde(default)]
    mergeable: bool,
    #[serde(default)]
    additions: Option<u64>,
    #[serde(default)]
    deletions: Option<u64>,
    #[serde(default)]
    changed_files: Option<u64>,
    #[serde(default)]
    comments: u64,
    /// Where its branch left the one it goes into.
    #[serde(default)]
    merge_base: Option<String>,
    #[serde(default)]
    requested_reviewers: Option<Vec<RawUser>>,
}

#[derive(Deserialize)]
struct RawReview {
    #[serde(default)]
    id: u64,
    user: Option<RawUser>,
    /// "APPROVED", "REQUEST_CHANGES", "COMMENT", "REQUEST_REVIEW" or "PENDING".
    #[serde(default)]
    state: String,
    #[serde(default)]
    body: String,
    /// Taken back by someone allowed to.
    #[serde(default)]
    dismissed: bool,
    #[serde(default)]
    submitted_at: Option<String>,
}

/// A review's verdict; None for one taken back, or not sent yet.
fn verdict(review: &RawReview) -> Option<ReviewState> {
    if review.dismissed {
        return None;
    }
    match review.state.as_str() {
        "APPROVED" => Some(ReviewState::Approved),
        "REQUEST_CHANGES" => Some(ReviewState::ChangesRequested),
        "COMMENT" => Some(ReviewState::Commented),
        "REQUEST_REVIEW" => Some(ReviewState::Requested),
        _ => None,
    }
}

/// Each reviewer's latest say (oldest reviews first): an approval or a request for changes
/// counts over later comments, and asking someone again waits on them again. Reviewers
/// asked who haven't answered come last.
fn latest_reviews(raw: &[RawReview], requested: Vec<String>) -> Vec<Review> {
    let mut result: Vec<Review> = Vec::new();
    for review in raw {
        let Some(author) = review.user.as_ref().map(|user| user.login.clone()) else {
            continue;
        };
        let existing = result.iter().position(|r| r.author == author);
        match (verdict(review), existing) {
            (None, Some(index)) if review.dismissed => {
                result.remove(index);
            }
            (None, _) => {}
            (Some(ReviewState::Commented), Some(_)) => {}
            (Some(state), Some(index)) => result[index].state = state,
            (Some(state), None) => result.push(Review { author, state }),
        }
    }
    for author in requested {
        if !result.iter().any(|review| review.author == author) {
            result.push(Review {
                author,
                state: ReviewState::Requested,
            });
        }
    }
    // Those asked come after those who answered.
    result.sort_by_key(|review| review.state == ReviewState::Requested);
    result
}

/// What the server says of whether it can be merged: Forgejo only tells whether it
/// conflicts.
fn mergeable(state: RequestState, mergeable: bool) -> Option<Mergeable> {
    (state == RequestState::Open).then_some(if mergeable {
        Mergeable::Ready
    } else {
        Mergeable::Conflicts
    })
}

async fn reviews_of(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> Vec<RawReview> {
    get_json(
        client,
        repo,
        &format!("{}/pulls/{number}/reviews?limit=50", repo.api()),
        sign_in,
    )
    .await
    .unwrap_or_default()
}

/// Pull request `number` in full.
pub(crate) async fn details(
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> Result<RequestDetails> {
    let client = client()?;
    let site = repo.site();
    let response = get(
        &client,
        repo,
        &format!("{}/pulls/{number}", repo.api()),
        sign_in,
    )
    .await?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            401 | 404 => format!("{site} didn't show pull request #{number}: it isn't there, or this repository is private and you aren't signed in to {site}.").into(),
            status => format!("{site} didn't show pull request #{number} ({status}).").into(),
        });
    }
    let pull: RawDetails = response
        .json()
        .await
        .map_err(|e| format!("Couldn't read pull request #{number} ({e})"))?;
    let raw_reviews = reviews_of(&client, repo, sign_in, number).await;
    let checks = match &pull.head.sha {
        Some(sha) => super::ci::commit_checks(&client, repo, sign_in, sha).await,
        None => Vec::new(),
    };
    let state = if pull.merged {
        RequestState::Merged
    } else if pull.state == "closed" {
        RequestState::Closed
    } else if pull.draft {
        RequestState::Draft
    } else {
        RequestState::Open
    };
    let requested = pull
        .requested_reviewers
        .unwrap_or_default()
        .into_iter()
        .map(|user| user.login)
        .collect();
    Ok(RequestDetails {
        number: pull.number,
        title: pull.title,
        url: pull.html_url,
        body: pull.body.unwrap_or_default(),
        author: pull.user.map(|user| user.login).unwrap_or_default(),
        mergeable: mergeable(state, pull.mergeable),
        state,
        base: pull.base.branch,
        branch: pull.head.branch,
        created: pull.created_at,
        additions: pull.additions,
        deletions: pull.deletions,
        files: pull.changed_files,
        comments: pull.comments,
        reviews: latest_reviews(&raw_reviews, requested),
        checks,
        forge: Forge::Forgejo,
        base_sha: pull.merge_base,
        head_sha: pull.head.sha,
        auto_merge: false,
    })
}

#[cfg(test)]
mod tests;
