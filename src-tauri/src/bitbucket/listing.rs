//! Listing a repository's open pull requests on Bitbucket (see `bitbucket`).

use std::path::Path;
use std::sync::LazyLock;
use std::time::Instant;

use serde_json::Value;

use super::raw::{RawPull, name_of};
use super::{
    Kept, LIST_WITHOUT_SIGN_IN, MAX_CHECKED, MAX_CHECKED_WITHOUT_SIGN_IN, PAGE, Page, QUIET_UNTIL,
    Repo, SLOW_DOWN, bitbucket_repo, ci, client, request, stored_sign_in, unreachable, waiting,
};
use crate::error::{Error, Result};
use crate::git::Credential;
use crate::github::{Forge, PullRequest};
use crate::said::said;

/// The fields the branch labels need, so each answer is small.
const LIST_FIELDS: &str = "next,values.id,values.title,values.draft,values.author.display_name,values.author.nickname,values.source.branch.name,values.source.commit.hash,values.source.repository.full_name,values.links.html.href";

/// The pull requests whose branches are in the repository itself (not in forks), each with
/// its branch's last commit (Bitbucket gives its first 12 characters).
pub(crate) fn from_repo(raw: Vec<RawPull>, repo: &Repo) -> Vec<(PullRequest, Option<String>)> {
    let full_name = repo.full_name();
    raw.into_iter()
        .filter(|pull| {
            pull.source
                .repository
                .as_ref()
                .is_some_and(|source| source.full_name.eq_ignore_ascii_case(&full_name))
        })
        .map(|pull| {
            let sha = pull.source.commit.map(|commit| commit.hash);
            let request = PullRequest {
                number: pull.id,
                title: pull.title,
                url: pull.links.html.href,
                remote: repo.remote.clone(),
                branch: pull.source.branch.name,
                draft: pull.draft,
                author: name_of(pull.author.as_ref()),
                checks: None,
                forge: Forge::Bitbucket,
            };
            (request, sha)
        })
        .collect()
}

/// Lists of open pull requests asked for without a sign-in, by address, and when: asked
/// for again only after [`LIST_WITHOUT_SIGN_IN`].
static LISTED: Kept<String, Vec<RawPullKept>> = LazyLock::new(Default::default);

/// What's kept of a pull request in [`LISTED`]: its answer, as JSON.
type RawPullKept = Value;

/// The open pull requests of the repository's Bitbucket remote, with how their builds
/// went. Empty for other remotes.
pub async fn pull_requests(path: &Path) -> Result<Vec<PullRequest>> {
    let path = path.to_owned();
    let (repo, sign_in) = tauri::async_runtime::spawn_blocking(move || {
        let repo = bitbucket_repo(&path)?;
        let sign_in = repo.as_ref().and_then(|_| stored_sign_in(&path));
        Ok::<_, Error>((repo, sign_in))
    })
    .await
    .map_err(|e| e.to_string())??;
    let Some(repo) = repo else {
        return Ok(Vec::new());
    };
    let client = client()?;
    let url = format!(
        "{}/pullrequests?state=OPEN&pagelen={PAGE}&fields={LIST_FIELDS}",
        repo.api()
    );
    let (raw, signed_in) = open_pulls(&client, &url, sign_in.as_ref()).await?;
    let sign_in = sign_in.filter(|_| signed_in);
    let most = if signed_in {
        MAX_CHECKED
    } else {
        MAX_CHECKED_WITHOUT_SIGN_IN
    };
    let raw: Vec<RawPull> = raw
        .into_iter()
        .filter_map(|value| serde_json::from_value(value).ok())
        .collect();
    let mut result = Vec::new();
    for (index, (mut pull, sha)) in from_repo(raw, &repo).into_iter().enumerate() {
        if let Some(sha) = sha.filter(|_| index < most) {
            pull.checks = ci::state(&client, &repo, sign_in.as_ref(), &sha).await;
        }
        result.push(pull);
    }
    Ok(result)
}

/// The first page of open pull requests at `url`, as JSON, and whether it was read signed
/// in. Asked again with the last answer's ETag; without a sign-in, at most every few
/// minutes. None of it when the repository can't be read (a private one, not signed in).
async fn open_pulls(
    client: &reqwest::Client,
    url: &str,
    sign_in: Option<&Credential>,
) -> Result<(Vec<Value>, bool)> {
    if sign_in.is_none()
        && let Some((at, kept)) = LISTED.lock().unwrap_or_else(|e| e.into_inner()).get(url)
        && at.elapsed() < LIST_WITHOUT_SIGN_IN
    {
        return Ok((kept.clone(), false));
    }
    if let Some(error) = waiting() {
        return Err(error);
    }
    let who = sign_in.map(|sign_in| format!("{}:{}", sign_in.username, sign_in.password));
    let mut answer = crate::conditional::send(
        &crate::conditional::key(url, who.as_deref()),
        request(client, reqwest::Method::GET, url, sign_in),
    )
    .await
    .map_err(|e| unreachable(&e))?;
    let mut signed_in = sign_in.is_some();
    if answer.status == reqwest::StatusCode::UNAUTHORIZED && signed_in {
        // Bitbucket turned the sign-in down: a public repository still answers without.
        signed_in = false;
        answer = crate::conditional::send(
            &crate::conditional::key(url, None),
            request(client, reqwest::Method::GET, url, None),
        )
        .await
        .map_err(|e| unreachable(&e))?;
    }
    if answer.status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        *QUIET_UNTIL.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + SLOW_DOWN);
        return Err(waiting().unwrap_or_else(|| said!("failed.bitbucketAskedToSlowDown").into()));
    }
    if !answer.status.is_success() {
        // No access (a private repository without a sign-in): no badges.
        return Ok((Vec::new(), signed_in));
    }
    let page: Page<Value> = serde_json::from_str(&answer.body)
        .map_err(|e| format!("Couldn't read the pull requests ({e})"))?;
    if !signed_in {
        LISTED
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(url.to_owned(), (Instant::now(), page.values.clone()));
    }
    Ok((page.values, signed_in))
}
