//! Opening a pull request on GitHub, and reading one in full: its reviews and checks.

mod checks;

use serde::Deserialize;

use super::{Forge, PullRequest, RawPull, api_request, client};
use crate::error::Result;
use crate::requests::{
    Mergeable, NewRequest, RequestDetails, RequestState, Review, ReviewState, error_message,
};
use checks::name_workflows;

pub(crate) use checks::commit_checks;
pub(super) use checks::job_state;
pub(crate) use checks::trigger;

/// People and teams to ask for a review: `@user` are people; `@org/team` teams of the
/// repository's own organization. Email addresses, and the request's author (who can't
/// review it), are left out.
pub(crate) fn reviewers_and_teams(
    full_name: &str,
    wanted: &[String],
    author: &str,
) -> (Vec<String>, Vec<String>) {
    let org = full_name
        .split('/')
        .next()
        .unwrap_or_default()
        .to_lowercase();
    let (mut people, mut teams) = (Vec::new(), Vec::new());
    for name in wanted {
        let Some(name) = name.strip_prefix('@') else {
            continue;
        };
        match name.split_once('/') {
            Some((team_org, team)) if team_org.to_lowercase() == org => teams.push(team.to_owned()),
            Some(_) => {}
            None if !name.eq_ignore_ascii_case(author) => people.push(name.to_owned()),
            None => {}
        }
    }
    (people, teams)
}

/// Ask for reviews on pull request `number`. It's opened by then, so a refusal (someone
/// without access, say) leaves it as it is: the request shows who was asked.
pub(crate) async fn ask_for_reviews(
    full_name: &str,
    token: &str,
    number: u64,
    wanted: &[String],
    author: &str,
) {
    let (reviewers, team_reviewers) = reviewers_and_teams(full_name, wanted, author);
    if reviewers.is_empty() && team_reviewers.is_empty() {
        return;
    }
    let Ok(client) = client() else {
        return;
    };
    let _ = client
        .post(crate::github::url(&format!(
            "/repos/{full_name}/pulls/{number}/requested_reviewers"
        )))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .bearer_auth(token)
        .json(&serde_json::json!({ "reviewers": reviewers, "team_reviewers": team_reviewers }))
        .send()
        .await;
}

/// Open a pull request from `request.branch` into `request.base`.
pub(crate) async fn create(
    remote: &str,
    full_name: &str,
    token: &str,
    request: &NewRequest,
) -> Result<PullRequest> {
    let body = serde_json::json!({
        "title": request.title.trim(),
        "head": request.branch,
        "base": request.base,
        "body": request.body,
        "draft": request.draft,
    });
    let response = client()?
        .post(crate::github::url(&format!("/repos/{full_name}/pulls")))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .bearer_auth(token)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Couldn't reach GitHub ({e})"))?;
    let status = response.status();
    if !status.is_success() {
        let answer: serde_json::Value = response.json().await.unwrap_or_default();
        let message = error_message(&answer).unwrap_or_else(|| status.to_string());
        return Err(match status.as_u16() {
            401 => "GitHub didn't accept the token git keeps: sign in again in Settings.".into(),
            403 | 404 => format!(
                "GitHub didn't let you open it ({message}). The token may not be allowed to write pull requests here."
            )
            .into(),
            _ => format!("GitHub didn't open it: {message}").into(),
        });
    }
    let pull: RawPull = response
        .json()
        .await
        .map_err(|e| format!("Couldn't read GitHub's answer ({e})"))?;
    let author = pull
        .user
        .as_ref()
        .map(|user| user.login.as_str())
        .unwrap_or_default();
    ask_for_reviews(full_name, token, pull.number, &request.reviewers, author).await;
    Ok(PullRequest {
        number: pull.number,
        title: pull.title,
        url: pull.html_url,
        remote: remote.to_owned(),
        branch: pull.head.branch,
        draft: pull.draft,
        author: pull.user.map(|user| user.login).unwrap_or_default(),
        checks: None,
        forge: Forge::GitHub,
    })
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
    user: Option<Login>,
    base: RawRef,
    head: RawRef,
    created_at: String,
    #[serde(default)]
    mergeable_state: Option<String>,
    #[serde(default)]
    comments: u64,
    #[serde(default)]
    review_comments: u64,
    additions: Option<u64>,
    deletions: Option<u64>,
    changed_files: Option<u64>,
    #[serde(default)]
    requested_reviewers: Vec<Login>,
    #[serde(default)]
    requested_teams: Vec<Team>,
    /// Set while auto-merge is on.
    #[serde(default)]
    auto_merge: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct Login {
    login: String,
}

#[derive(Deserialize)]
struct Team {
    name: String,
}

#[derive(Deserialize)]
struct RawRef {
    #[serde(rename = "ref")]
    branch: String,
    sha: String,
}

#[derive(Deserialize)]
struct RawReview {
    user: Option<Login>,
    state: String,
}

/// Each reviewer's latest say: an approval or a request for changes counts over comments,
/// a dismissed review is taken back; reviewers asked who haven't answered come last.
fn reviews(raw: Vec<RawReview>, requested: Vec<String>) -> Vec<Review> {
    let mut result: Vec<Review> = Vec::new();
    for review in raw {
        let Some(author) = review.user.map(|user| user.login) else {
            continue;
        };
        let state = match review.state.as_str() {
            "APPROVED" => Some(ReviewState::Approved),
            "CHANGES_REQUESTED" => Some(ReviewState::ChangesRequested),
            "COMMENTED" => Some(ReviewState::Commented),
            "DISMISSED" => None,
            _ => continue,
        };
        let existing = result.iter().position(|r| r.author == author);
        match (state, existing) {
            (None, Some(index)) => {
                result.remove(index);
            }
            (None, None) => {}
            (Some(ReviewState::Commented), Some(_)) => {}
            (Some(state), Some(index)) => result[index].state = state,
            (Some(state), None) => result.push(Review { author, state }),
        }
    }
    for author in requested {
        // Asked again after reviewing: waiting on them again.
        result.retain(|review| review.author != author);
        result.push(Review {
            author,
            state: ReviewState::Requested,
        });
    }
    result
}

fn mergeable(state: Option<&str>) -> Option<Mergeable> {
    match state? {
        "clean" | "has_hooks" | "unstable" => Some(Mergeable::Ready),
        "dirty" => Some(Mergeable::Conflicts),
        "behind" => Some(Mergeable::Behind),
        "blocked" => Some(Mergeable::Blocked),
        "unknown" => Some(Mergeable::Checking),
        _ => None,
    }
}

/// Pull request `number` in full.
pub(crate) async fn details(
    full_name: &str,
    token: Option<&str>,
    number: u64,
) -> Result<RequestDetails> {
    let client = client()?;
    let base = crate::github::url(&format!("/repos/{full_name}"));
    let response = api_request(&client, format!("{base}/pulls/{number}"), token)
        .send()
        .await
        .map_err(|e| format!("Couldn't reach GitHub ({e})"))?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            401 => "GitHub didn't accept the token git keeps: sign in again in Settings.".into(),
            404 => format!("GitHub didn't show pull request #{number}: it isn't there, or this repository is private and you're not signed in.").into(),
            _ => format!("GitHub didn't show pull request #{number} ({}).", response.status()).into(),
        });
    }
    let pull: RawDetails = response
        .json()
        .await
        .map_err(|e| format!("Couldn't read pull request #{number} ({e})"))?;

    let get = |url: String| api_request(&client, url, token).send();
    let raw_reviews: Vec<RawReview> =
        match get(format!("{base}/pulls/{number}/reviews?per_page=100")).await {
            Ok(answer) if answer.status().is_success() => answer.json().await.unwrap_or_default(),
            _ => Vec::new(),
        };
    let requested = pull
        .requested_reviewers
        .into_iter()
        .map(|user| user.login)
        .chain(pull.requested_teams.into_iter().map(|team| team.name))
        .collect();

    let mut checks = commit_checks(&client, full_name, token, &pull.head.sha).await;
    name_workflows(&client, full_name, token, &pull.head.sha, &mut checks).await;

    let (base_sha, head_sha) = (Some(pull.base.sha.clone()), Some(pull.head.sha.clone()));
    let state = if pull.merged {
        RequestState::Merged
    } else if pull.state == "closed" {
        RequestState::Closed
    } else if pull.draft {
        RequestState::Draft
    } else {
        RequestState::Open
    };
    Ok(RequestDetails {
        number: pull.number,
        title: pull.title,
        url: pull.html_url,
        body: pull.body.unwrap_or_default(),
        author: pull.user.map(|user| user.login).unwrap_or_default(),
        mergeable: if state == RequestState::Open {
            mergeable(pull.mergeable_state.as_deref())
        } else {
            None
        },
        state,
        base: pull.base.branch,
        branch: pull.head.branch,
        created: pull.created_at,
        additions: pull.additions,
        deletions: pull.deletions,
        files: pull.changed_files,
        comments: pull.comments + pull.review_comments,
        reviews: reviews(raw_reviews, requested),
        checks,
        forge: Forge::GitHub,
        base_sha,
        head_sha,
        auto_merge: pull.auto_merge.is_some_and(|value| !value.is_null()),
    })
}

#[cfg(test)]
mod tests;
