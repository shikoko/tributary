//! Pull requests on Bitbucket: opening one, reading one in full (its reviewers, builds and
//! whether it can be merged), its conversation and tasks, and commenting on, approving,
//! asking for changes to and merging it, ticking its tasks off, making it a draft or ready for
//! review, and asking more people to review it.

use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use serde::Deserialize;
use serde_json::{Value, json};

use super::account::{RawYou, Who, who};
use super::{RawPull, RawUser, Repo, all_pages, api, client, from_repo, name_of, send};
use crate::error::Result;
use crate::git::Credential;
use crate::github::PullRequest;
use crate::requests::{NewRequest, RecentRequest};
use crate::said::said;

mod conversation;
mod details;
mod edits;
mod merging;
mod tasks;

pub(crate) use conversation::conversation;
pub(crate) use details::details;
pub(crate) use edits::{change, comment, review};
pub(crate) use merging::merge;
pub(crate) use tasks::set_task;

/// Who each sign-in belongs to (by its email and a hash of its token), as Bitbucket said.
static YOU: LazyLock<Mutex<HashMap<String, You>>> = LazyLock::new(Default::default);

/// Who you are on Bitbucket, for what's yours in a pull request.
#[derive(Clone)]
struct You {
    name: String,
    uuid: Option<String>,
}

fn sign_in_key(sign_in: &Credential) -> String {
    crate::conditional::key(&sign_in.username, Some(&sign_in.password))
}

/// Who `sign_in` belongs to: asked once, then kept.
async fn you(client: &reqwest::Client, sign_in: &Credential) -> Option<You> {
    let key = sign_in_key(sign_in);
    if let Some(you) = YOU.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
        return Some(you.clone());
    }
    let Ok(Who::You(raw)) = who(client, sign_in).await else {
        return None;
    };
    let you = you_from(raw);
    YOU.lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, you.clone());
    Some(you)
}

fn you_from(raw: RawYou) -> You {
    You {
        name: raw
            .display_name
            .clone()
            .filter(|name| !name.trim().is_empty())
            .or(raw.nickname.clone())
            .or(raw.username.clone())
            .unwrap_or_default(),
        uuid: raw.uuid,
    }
}

#[derive(Deserialize)]
struct RawMember {
    user: RawUser,
}

/// The people among `wanted` (`@maya`, `maya`, their name as Bitbucket shows it, or their
/// account id), found among `people`: their uuids, and the names not found.
fn reviewers(wanted: &[String], people: &[RawUser]) -> (Vec<String>, Vec<String>) {
    let mut found = Vec::new();
    let mut missing = Vec::new();
    for name in wanted {
        let name = name.trim().trim_start_matches('@').trim();
        if name.is_empty() {
            continue;
        }
        let same = |other: &Option<String>| {
            other
                .as_deref()
                .is_some_and(|other| other.eq_ignore_ascii_case(name))
        };
        let person = people.iter().find(|person| {
            same(&person.nickname)
                || same(&person.display_name)
                || same(&person.account_id)
                || same(&person.uuid)
        });
        match person.and_then(|person| person.uuid.clone()) {
            Some(uuid) if !found.contains(&uuid) => found.push(uuid),
            Some(_) => {}
            None => missing.push(name.to_owned()),
        }
    }
    (found, missing)
}

/// The uuids of the people `wanted` (as [`reviewers`] takes them), among the members of the
/// repository's workspace, or who isn't one.
async fn reviewer_uuids(
    client: &reqwest::Client,
    repo: &Repo,
    sign_in: &Credential,
    wanted: &[String],
) -> Result<Vec<String>> {
    let members: Vec<RawMember> = all_pages(
        client,
        &format!(
            "{}/workspaces/{}/members?pagelen=100",
            api().root,
            repo.workspace
        ),
        Some(sign_in),
        5,
        "look up the reviewers",
    )
    .await?;
    let people: Vec<RawUser> = members.into_iter().map(|member| member.user).collect();
    let (found, missing) = reviewers(wanted, &people);
    if !missing.is_empty() {
        return Err(format!(
            "{} isn't in the {} workspace on Bitbucket: ask for a review from someone who is.",
            super::listed(&missing),
            repo.workspace
        )
        .into());
    }
    Ok(found)
}

/// Open a pull request from `request.branch` into `request.base`, with the people asked to
/// review it and the repository's default reviewers (as Bitbucket's own page adds them).
pub(crate) async fn create(
    repo: &Repo,
    sign_in: &Credential,
    request: &NewRequest,
) -> Result<PullRequest> {
    let client = client()?;
    let me = you(&client, sign_in).await;
    let mut uuids = Vec::new();
    if !request.reviewers.is_empty() {
        uuids.extend(reviewer_uuids(&client, repo, sign_in, &request.reviewers).await?);
    }
    let defaults: Vec<RawUser> = all_pages::<Value>(
        &client,
        &format!("{}/effective-default-reviewers?pagelen=100", repo.api()),
        Some(sign_in),
        1,
        "list the default reviewers",
    )
    .await
    .unwrap_or_default()
    .into_iter()
    .filter_map(|entry| serde_json::from_value(entry.get("user")?.clone()).ok())
    .collect();
    uuids.extend(defaults.into_iter().filter_map(|user| user.uuid));
    // You can't review your own.
    let mine = me.as_ref().and_then(|me| me.uuid.clone());
    let mut seen = HashSet::new();
    uuids.retain(|uuid| Some(uuid) != mine.as_ref() && seen.insert(uuid.clone()));
    let body = json!({
        "title": request.title.trim(),
        "description": request.body,
        "source": { "branch": { "name": request.branch } },
        "destination": { "branch": { "name": request.base } },
        "draft": request.draft,
        "reviewers": uuids.iter().map(|uuid| json!({ "uuid": uuid })).collect::<Vec<_>>(),
    });
    let sent = send(
        sign_in,
        reqwest::Method::POST,
        &format!("{}/pullrequests", repo.api()),
        body,
        "open it",
    )
    .await?;
    let raw: RawPull = serde_json::from_value(sent.body)
        .map_err(|e| format!("Couldn't read Bitbucket's answer ({e})"))?;
    let (pull, _) = from_repo(vec![raw], repo)
        .into_iter()
        .next()
        .ok_or_else(|| said!("failed.bitbucketOpenedItFromAnotherRepository"))?;
    Ok(pull)
}

/// The fields a pull request is read for, for Team activity.
const RECENT_FIELDS: &str = "next,values.id,values.title,values.state,values.draft,values.created_on,values.updated_on,values.merge_commit.date,values.author.display_name,values.author.nickname";

#[derive(Deserialize)]
struct RawRecent {
    id: u64,
    #[serde(default)]
    title: String,
    /// "OPEN", "MERGED", "DECLINED" or "SUPERSEDED".
    #[serde(default)]
    state: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    created_on: String,
    #[serde(default)]
    updated_on: Option<String>,
    #[serde(default)]
    merge_commit: Option<RawMergeCommit>,
    #[serde(default)]
    author: Option<RawUser>,
}

#[derive(Deserialize)]
struct RawMergeCommit {
    #[serde(default)]
    date: Option<String>,
}

/// A pull request, for Team activity. Bitbucket doesn't say when one was merged or declined:
/// a merge commit's date is when it was merged, unless it's older than the pull request (a
/// fast-forward, whose commit was written before); otherwise it's when it last changed.
fn recent_from(raw: RawRecent) -> RecentRequest {
    let created = crate::ci_log::seconds(&raw.created_on);
    let merged = (raw.state == "MERGED").then(|| {
        raw.merge_commit
            .and_then(|commit| commit.date)
            .filter(|date| crate::ci_log::seconds(date) >= created)
            .or_else(|| raw.updated_on.clone())
            .unwrap_or_else(|| raw.created_on.clone())
    });
    let closed = match raw.state.as_str() {
        "MERGED" => merged.clone(),
        "DECLINED" | "SUPERSEDED" => Some(raw.updated_on.unwrap_or_else(|| raw.created_on.clone())),
        _ => None,
    };
    RecentRequest {
        number: raw.id,
        title: raw.title,
        author: name_of(raw.author.as_ref()),
        draft: raw.draft,
        created: raw.created_on,
        merged,
        closed,
    }
}

/// The repository's latest pull requests, open or not, the most recently changed first (at
/// most 100), for Team activity: none when Bitbucket doesn't give them.
pub(crate) async fn recent(repo: &Repo, sign_in: Option<&Credential>) -> Vec<RecentRequest> {
    let Ok(client) = client() else {
        return Vec::new();
    };
    let url = format!(
        "{}/pullrequests?state=OPEN&state=MERGED&state=DECLINED&state=SUPERSEDED&sort=-updated_on&pagelen=50&fields={RECENT_FIELDS}",
        repo.api()
    );
    let raw: Vec<RawRecent> = all_pages(&client, &url, sign_in, 2, "list the pull requests")
        .await
        .unwrap_or_default();
    raw.into_iter().map(recent_from).collect()
}

/// Reads a test answer, for the tests here and in pulls/.
#[cfg(test)]
fn fixture<T: serde::de::DeserializeOwned>(text: &str) -> T {
    serde_json::from_str(text).unwrap_or_else(|e| panic!("{e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bitbucket::Page;

    #[test]
    fn finds_reviewers_by_their_names() {
        let people: Vec<RawUser> = serde_json::from_value(json!([
            {"display_name": "Maya Chen", "nickname": "maya", "uuid": "{1}", "account_id": "712020:a"},
            {"display_name": "Theo Park", "nickname": "theo-p", "uuid": "{2}", "account_id": "712020:b"},
        ]))
        .unwrap_or_else(|e| panic!("{e}"));
        let (found, missing) = reviewers(
            &[
                "@maya".into(),
                "Theo Park".into(),
                "712020:a".into(),
                "@nobody".into(),
                " ".into(),
            ],
            &people,
        );
        assert_eq!(found, ["{1}", "{2}"]);
        assert_eq!(missing, ["nobody"]);
    }

    #[test]
    fn says_when_pull_requests_were_merged_or_declined() {
        // As Bitbucket gave them (names changed): open and declined ones, then merged ones.
        let page: Page<RawRecent> = serde_json::from_str(include_str!(
            "../../tests/bitbucket/pullrequests-recent.json"
        ))
        .unwrap_or_else(|e| panic!("{e}"));
        let recent: Vec<RecentRequest> = page.values.into_iter().map(recent_from).collect();
        assert_eq!(recent.len(), 5);
        let open = &recent[0];
        assert_eq!(
            (
                open.number,
                open.author.as_str(),
                open.merged.as_deref(),
                open.closed.as_deref()
            ),
            (5624, "studio-renovate-bot", None, None)
        );
        let declined = recent
            .iter()
            .find(|request| request.number == 5510)
            .unwrap();
        assert_eq!(declined.merged, None);
        assert!(declined.closed.is_some());

        let page: Page<RawRecent> = serde_json::from_str(include_str!(
            "../../tests/bitbucket/pullrequests-merged.json"
        ))
        .unwrap_or_else(|e| panic!("{e}"));
        let merged: Vec<RecentRequest> = page.values.into_iter().map(recent_from).collect();
        assert_eq!(merged[1].author, "Rosa Bell");
        assert_eq!(
            merged[1].merged.as_deref(),
            Some("2026-12-07T09:01:09+00:00")
        );
        assert_eq!(merged[1].closed, merged[1].merged);

        // A fast-forward's commit was written before the pull request: when it last changed.
        let fast = recent_from(
            serde_json::from_value(json!({
                "id": 9, "title": "Fix the export", "state": "MERGED",
                "created_on": "2026-12-04T10:00:00+00:00",
                "updated_on": "2026-12-05T08:30:00.5+00:00",
                "merge_commit": {"hash": "abc", "date": "2026-12-03T22:00:00+02:00"},
                "author": {"display_name": "Maya Chen", "nickname": "maya"},
            }))
            .unwrap_or_else(|e| panic!("{e}")),
        );
        assert_eq!(fast.merged.as_deref(), Some("2026-12-05T08:30:00.5+00:00"));
        assert_eq!(fast.author, "Maya Chen");
    }
}
