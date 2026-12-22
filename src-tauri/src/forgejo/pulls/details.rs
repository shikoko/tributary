//! One pull request on a Forgejo server in full: where it stands, its reviews and its checks.

use serde::Deserialize;

use super::super::{PAGE, RawBranch, RawUser, Repo, ci, get, get_json};
use super::changing::auto_merge;
use crate::error::Result;
use crate::git::Credential;
use crate::github::{Forge, client};
use crate::requests::{Mergeable, RequestDetails, RequestState, Review, ReviewState};

/// At most this many pages of reviews are read.
const REVIEW_PAGES: usize = 10;

#[derive(Deserialize)]
pub(super) struct RawDetails {
    number: u64,
    pub(super) title: String,
    html_url: String,
    #[serde(default)]
    body: Option<String>,
    state: String,
    #[serde(default)]
    merged: bool,
    #[serde(default)]
    draft: bool,
    pub(super) user: Option<RawUser>,
    pub(super) head: RawBranch,
    pub(super) base: RawBranch,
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
    pub(super) merge_base: Option<String>,
    #[serde(default)]
    pub(super) requested_reviewers: Option<Vec<RawUser>>,
    #[serde(default)]
    pub(super) requested_reviewers_teams: Option<Vec<RawTeam>>,
}

/// A team of the organization the repository is in.
#[derive(Deserialize)]
pub(super) struct RawTeam {
    pub(super) name: String,
}

#[derive(Deserialize)]
pub(super) struct RawReview {
    #[serde(default)]
    pub(super) id: u64,
    pub(super) user: Option<RawUser>,
    /// "APPROVED", "REQUEST_CHANGES", "COMMENT", "REQUEST_REVIEW" or "PENDING".
    #[serde(default)]
    state: String,
    #[serde(default)]
    pub(super) body: String,
    /// Taken back by someone allowed to.
    #[serde(default)]
    dismissed: bool,
    #[serde(default)]
    pub(super) submitted_at: Option<String>,
    /// How many comments on lines it has.
    #[serde(default)]
    pub(super) comments_count: u64,
    /// The pull request's last commit when it was written.
    #[serde(default)]
    pub(super) commit_id: Option<String>,
}

impl RawReview {
    /// It's a review someone sent: not one they're still writing, or were asked for.
    pub(super) fn sent(&self) -> bool {
        !matches!(self.state.as_str(), "PENDING" | "REQUEST_REVIEW")
    }
}

/// A review's verdict; None for one taken back, or not sent yet.
pub(super) fn verdict(review: &RawReview) -> Option<ReviewState> {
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
pub(super) fn latest_reviews(raw: &[RawReview], requested: Vec<String>) -> Vec<Review> {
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
pub(super) fn mergeable(state: RequestState, mergeable: bool) -> Option<Mergeable> {
    (state == RequestState::Open).then_some(if mergeable {
        Mergeable::Ready
    } else {
        Mergeable::Conflicts
    })
}

/// Its reviews, oldest first.
pub(super) async fn reviews_of(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> Vec<RawReview> {
    let mut reviews = Vec::new();
    for page in 1..=REVIEW_PAGES {
        let url = format!(
            "{}/pulls/{number}/reviews?limit={PAGE}&page={page}",
            repo.api()
        );
        let found: Vec<RawReview> = get_json(client, repo, &url, sign_in)
            .await
            .unwrap_or_default();
        let last = found.len() < PAGE;
        reviews.extend(found);
        if last {
            break;
        }
    }
    reviews
}

/// Pull request `number`, as the server has it now.
pub(super) async fn pull(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> Result<RawDetails> {
    let site = repo.site();
    let response = get(
        client,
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
    response
        .json()
        .await
        .map_err(|e| format!("Couldn't read pull request #{number} ({e})").into())
}

/// Pull request `number` in full.
pub(crate) async fn details(
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> Result<RequestDetails> {
    let client = client()?;
    let pull = pull(&client, repo, sign_in, number).await?;
    let raw_reviews = reviews_of(&client, repo, sign_in, number).await;
    let checks = match &pull.head.sha {
        Some(sha) => ci::commit_checks(&client, repo, sign_in, sha).await,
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
        .chain(
            pull.requested_reviewers_teams
                .unwrap_or_default()
                .into_iter()
                .map(|team| team.name),
        )
        .collect();
    let auto_merge =
        state == RequestState::Open && auto_merge(&client, repo, sign_in, number).await;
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
        auto_merge,
    })
}
