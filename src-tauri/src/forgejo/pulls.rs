//! Pull requests on a Forgejo server: opening one, reading one in full (its reviews and
//! checks), its conversation, and commenting on, reviewing and merging it.

mod conversation;
mod details;
mod merging;

use serde_json::json;

use super::{RawPull, Repo, from_repo, send};
use crate::error::Result;
use crate::git::Credential;
use crate::github::PullRequest;
use crate::requests::NewRequest;

pub(crate) use conversation::{comment, conversation, review};
pub(crate) use details::details;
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

#[cfg(test)]
mod tests;
