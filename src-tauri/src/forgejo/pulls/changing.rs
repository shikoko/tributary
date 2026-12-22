//! Changing an open pull request on a Forgejo server from the app: ready for review or back
//! to a draft (by its title's "WIP:"), asking more people and teams to review it, and merging
//! by itself once its checks pass.

use serde::Deserialize;
use serde_json::json;

use super::super::{RawUser, Repo, ci, get_json, send};
use super::details::{RawTeam, pull};
use super::{draft_title, ready_title, reviewers};
use crate::bitbucket::encode;
use crate::error::{Error, Result};
use crate::git::Credential;
use crate::github::{CheckState, client};
use crate::requests::{Check, RequestChange};
use crate::said::said;

/// Something in a pull request's timeline: "comment", "pull_push", ….
#[derive(Deserialize)]
pub(super) struct RawEvent {
    #[serde(default, rename = "type")]
    kind: String,
}

/// Whether it was last set to merge by itself, by its timeline (oldest first): the pull
/// request itself doesn't say. Pushing to it or closing it doesn't undo that.
pub(super) fn merges_by_itself(timeline: &[RawEvent]) -> bool {
    timeline
        .iter()
        .rev()
        .find_map(|event| match event.kind.as_str() {
            "pull_scheduled_merge" => Some(true),
            "pull_cancel_scheduled_merge" => Some(false),
            _ => None,
        })
        .unwrap_or(false)
}

/// Whether pull request `number` is set to merge by itself.
pub(super) async fn auto_merge(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: Option<&Credential>,
    number: u64,
) -> bool {
    let url = format!("{}/issues/{number}/timeline", repo.api());
    let timeline: Option<Vec<RawEvent>> = get_json(client, repo, &url, sign_in).await;
    merges_by_itself(&timeline.unwrap_or_default())
}

/// What a branch asks of a pull request that goes into it.
#[derive(Deserialize)]
struct RawBase {
    /// Its checks (or some of them) have to pass first.
    #[serde(default)]
    enable_status_check: bool,
}

/// What Forgejo would wait for before it merges one with these checks by itself.
#[derive(Debug, PartialEq, Eq)]
enum WaitsFor {
    /// Every check that counts.
    Checks,
    /// Nothing: it has no checks, and none have to pass.
    Nothing,
    /// The first to pass, whatever the others do: Forgejo waits for the checks the branch
    /// requires, and this one requires none.
    First,
}

fn waits_for(required: bool, checks: &[Check]) -> WaitsFor {
    // Skipped ones have no state.
    let counted: Vec<CheckState> = checks.iter().filter_map(|check| check.state).collect();
    let passed = counted.iter().all(|state| *state == CheckState::Success);
    match counted.len() {
        _ if required => WaitsFor::Checks,
        0 => WaitsFor::Nothing,
        1 => WaitsFor::Checks,
        _ if passed => WaitsFor::Checks,
        _ => WaitsFor::First,
    }
}

/// Who a request for reviews was sent to.
#[derive(Deserialize)]
struct RawAsked {
    #[serde(default)]
    user: Option<RawUser>,
    #[serde(default)]
    team: Option<RawTeam>,
}

/// Those of `wanted` that aren't in `asked`, whatever their capitals: Forgejo leaves out
/// some names it can't ask (a team, in a person's own repository) without a word.
fn left_out(wanted: &[String], asked: &[String]) -> Vec<String> {
    wanted
        .iter()
        .filter(|name| !asked.iter().any(|each| each.eq_ignore_ascii_case(name)))
        .cloned()
        .collect()
}

/// Change pull request `number`: draft or not, more reviewers, or merging by itself.
pub(crate) async fn change(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    change: RequestChange,
) -> Result<String> {
    match change {
        RequestChange::Draft { draft } => set_draft(repo, sign_in, number, draft).await,
        RequestChange::Reviewers { reviewers } => ask(repo, sign_in, number, &reviewers).await,
        RequestChange::AutoMerge { on: true, method } => {
            merge_once_checked(repo, sign_in, number, method.as_deref()).await
        }
        RequestChange::AutoMerge { on: false, .. } => {
            send(
                repo,
                sign_in,
                reqwest::Method::DELETE,
                &format!("{}/pulls/{number}/merge", repo.api()),
                serde_json::Value::Null,
                "stop it merging by itself",
            )
            .await?;
            Ok(format!("#{number} won't merge by itself"))
        }
    }
}

async fn set_draft(repo: &Repo, sign_in: &Credential, number: u64, draft: bool) -> Result<String> {
    #[derive(Deserialize)]
    struct Changed {
        #[serde(default)]
        draft: bool,
    }
    let current = pull(&client()?, repo, Some(sign_in), number).await?;
    let retitle = async |title: &str| {
        let answer = send(
            repo,
            sign_in,
            reqwest::Method::PATCH,
            &format!("{}/pulls/{number}", repo.api()),
            json!({ "title": title }),
            if draft {
                "make it a draft"
            } else {
                "mark it ready for review"
            },
        )
        .await?;
        Ok::<_, Error>(serde_json::from_value::<Changed>(answer).is_ok_and(|now| now.draft))
    };
    let title = if draft {
        draft_title(&current.title)
    } else {
        ready_title(&current.title).to_owned()
    };
    // A server can have words of its own for a draft, in its settings: then its title goes
    // back to what it was.
    if retitle(&title).await? != draft {
        if title != current.title {
            retitle(&current.title).await?;
        }
        return Err(format!(
            "{} marks drafts in its own way: change #{number}'s title there.",
            repo.site()
        )
        .into());
    }
    Ok(if draft {
        format!("#{number} is a draft again")
    } else {
        format!("#{number} is ready for review")
    })
}

async fn ask(repo: &Repo, sign_in: &Credential, number: u64, wanted: &[String]) -> Result<String> {
    let current = pull(&client()?, repo, Some(sign_in), number).await?;
    let author = current.user.as_ref().map(|user| user.login.as_str());
    let (mut people, teams) = reviewers(wanted);
    people.retain(|name| author.is_none_or(|author| !author.eq_ignore_ascii_case(name)));
    if people.is_empty() && teams.is_empty() {
        return Err(said!("failed.nameSomeoneToAsk").into());
    }
    let answer = send(
        repo,
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pulls/{number}/requested_reviewers", repo.api()),
        json!({ "reviewers": people, "team_reviewers": teams }),
        "ask them to review it",
    )
    .await?;
    // It answers with those it asked now; those who were asked before are asked already.
    let asked: Vec<RawAsked> = serde_json::from_value(answer).unwrap_or_default();
    let (users, groups): (Vec<_>, Vec<_>) =
        asked.into_iter().map(|each| (each.user, each.team)).unzip();
    let users: Vec<String> = users
        .into_iter()
        .flatten()
        .chain(current.requested_reviewers.unwrap_or_default())
        .map(|user| user.login)
        .collect();
    let groups: Vec<String> = groups
        .into_iter()
        .flatten()
        .chain(current.requested_reviewers_teams.unwrap_or_default())
        .map(|team| team.name)
        .collect();
    let mut missed = left_out(&people, &users);
    missed.extend(left_out(&teams, &groups));
    if !missed.is_empty() {
        return Err(format!(
            "{} didn't ask {}: check the name.",
            repo.site(),
            missed.join(", ")
        )
        .into());
    }
    Ok(format!(
        "Asked {} to review #{number}",
        people
            .into_iter()
            .chain(teams)
            .collect::<Vec<_>>()
            .join(", ")
    ))
}

/// Have it merged with `method` once its checks pass. Forgejo waits for those the branch it
/// goes into requires. When that requires none it merges after the first to pass, while
/// others still run or fail, so that's turned down.
async fn merge_once_checked(
    repo: &Repo,
    sign_in: &Credential,
    number: u64,
    method: Option<&str>,
) -> Result<String> {
    let client = client()?;
    let current = pull(&client, repo, Some(sign_in), number).await?;
    let base = &current.base.branch;
    let url = format!("{}/branches/{}", repo.api(), encode(base));
    let rules: Option<RawBase> = get_json(&client, repo, &url, Some(sign_in)).await;
    let required = rules.is_some_and(|rules| rules.enable_status_check);
    let checks = match &current.head.sha {
        Some(sha) if !required => ci::commit_checks(&client, repo, Some(sign_in), sha).await,
        _ => Vec::new(),
    };
    let site = repo.site();
    match waits_for(required, &checks) {
        WaitsFor::Checks => {}
        WaitsFor::Nothing => {
            return Err(
                format!("#{number} has no checks to wait for: merge it now instead.").into(),
            );
        }
        WaitsFor::First => {
            return Err(format!("{site} would merge #{number} as soon as its first check passes, because {base} doesn't require any: protect {base} on {site} and turn on its status checks, or merge once they've all passed.").into());
        }
    }
    send(
        repo,
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pulls/{number}/merge", repo.api()),
        json!({ "Do": method.unwrap_or("merge"), "merge_when_checks_succeed": true }),
        "set it to merge by itself",
    )
    .await?;
    Ok(format!("#{number} merges by itself once its checks pass"))
}

#[cfg(test)]
mod tests;
