//! Bitbucket Cloud (bitbucket.org). Here: which repository is behind the repository's
//! remotes, asking Bitbucket's API, and its open pull requests for the branch labels, with
//! how their builds went. The API is asked with the sign-in git keeps for it, when there is
//! one (an Atlassian account's email and an API token); public repositories work without.
//!
//! Bitbucket allows 1,000 requests an hour to someone signed in, and 60 an hour to a
//! computer that isn't, so it's asked for less than GitHub is: answers are kept and asked
//! for again with their ETag, builds are asked about only for the newest commits, and when
//! Bitbucket says there were too many requests, it isn't asked again for a while.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::Value;

use crate::error::{Error, Result};
use crate::git::{Credential, Git};
use crate::github::CheckState;
use crate::links::Host;

pub mod account;
pub(crate) mod ci;
pub mod forks;
pub(crate) mod pipelines;
pub(crate) mod pulls;
pub(crate) mod site;

mod errors;
mod listing;
mod raw;

pub(crate) use errors::{explain, listed, missing_scopes};
pub(crate) use listing::from_repo;
pub use listing::pull_requests;
pub(crate) use raw::{RawEnd, RawHref, RawName, RawPull, RawPullLinks, RawUser, name_of};

/// Answers kept a while: each with when it was asked.
pub(crate) type Kept<K, V> = LazyLock<Mutex<HashMap<K, (Instant, V)>>>;

/// Bitbucket's own name for git's credential helper: what git signs in to.
pub(crate) const HOST: &str = "bitbucket.org";
/// Bitbucket's web pages.
pub(crate) const WEB: &str = "https://bitbucket.org";
/// Bitbucket's API, and the name its sign-in is kept under (an email and a token, which
/// the API wants, where git wants a user name and the token).
const API: &str = "https://api.bitbucket.org/2.0";
const API_HOST: &str = "api.bitbucket.org";
/// What to call it.
pub(crate) const SITE: &str = "Bitbucket";

/// Pull requests are listed this many at a time (Bitbucket gives at most 50).
pub(crate) const PAGE: usize = 50;
/// At most this many pull requests get their builds looked up, signed in or not.
const MAX_CHECKED: usize = 15;
const MAX_CHECKED_WITHOUT_SIGN_IN: usize = 4;
/// Without a sign-in, the open pull requests are asked for at most this often: Bitbucket
/// allows a computer 60 requests an hour.
const LIST_WITHOUT_SIGN_IN: Duration = Duration::from_secs(5 * 60);
/// How long to leave Bitbucket alone after it says there were too many requests, when it
/// doesn't say.
const SLOW_DOWN: Duration = Duration::from_secs(5 * 60);

/// Where Bitbucket's API is, and the name its sign-in is kept under. The tests point it at
/// a stand-in server on this computer with `TRIBUTARY_BITBUCKET_API` (only in a debug
/// build: the app itself always asks bitbucket.org).
pub(crate) struct Api {
    /// Like `https://api.bitbucket.org/2.0`.
    pub(crate) root: String,
    /// Like `api.bitbucket.org`.
    pub(crate) host: String,
    /// The API is on this computer, not reached through a proxy.
    local: bool,
}

pub(crate) fn api() -> Api {
    if cfg!(debug_assertions)
        && let Ok(address) = std::env::var("TRIBUTARY_BITBUCKET_API")
        && let Some(host) = address
            .strip_prefix("http://")
            .or_else(|| address.strip_prefix("https://"))
    {
        let host = host.trim_end_matches('/').to_owned();
        return Api {
            root: format!("{}/2.0", address.trim_end_matches('/')),
            host,
            local: true,
        };
    }
    Api {
        root: API.to_owned(),
        host: API_HOST.to_owned(),
        local: false,
    }
}

/// An HTTP client for Bitbucket's API.
pub(crate) fn client() -> Result<reqwest::Client> {
    crate::github::client_waiting(Duration::from_secs(20), !api().local)
}

/// A repository on Bitbucket, behind one of the repository's remotes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Repo {
    pub(crate) remote: String,
    /// Its workspace, like "northwind".
    pub(crate) workspace: String,
    /// Its name in addresses, like "atlas-ui".
    pub(crate) slug: String,
}

impl Repo {
    /// "workspace/slug".
    pub(crate) fn full_name(&self) -> String {
        format!("{}/{}", self.workspace, self.slug)
    }

    /// The repository in the API, like `https://api.bitbucket.org/2.0/repositories/ws/repo`.
    pub(crate) fn api(&self) -> String {
        format!("{}/repositories/{}", api().root, self.full_name())
    }

    /// Its page on Bitbucket, like `https://bitbucket.org/ws/repo`.
    pub(crate) fn page(&self) -> String {
        format!("{WEB}/{}", self.full_name())
    }
}

/// `https://bitbucket.org/ws/repo` → ("ws", "repo").
fn split_repo_url(url: &str) -> Option<(String, String)> {
    let path = url.strip_prefix(WEB)?.strip_prefix('/')?;
    let mut parts = path.trim_matches('/').split('/');
    let (workspace, slug) = (parts.next()?, parts.next()?);
    if workspace.is_empty() || slug.is_empty() || parts.next().is_some() {
        return None;
    }
    Some((workspace.to_owned(), slug.to_owned()))
}

/// The Bitbucket repository behind the repository's remotes (origin's, if it's on one).
pub(crate) fn bitbucket_repo(path: &Path) -> Result<Option<Repo>> {
    let repo = crate::repo::open(path)?;
    let remotes = crate::repo::web_remotes(&repo);
    let on_bitbucket: Vec<_> = remotes
        .into_iter()
        .filter(|remote| remote.host == Host::Bitbucket)
        .collect();
    let chosen = on_bitbucket
        .iter()
        .find(|remote| remote.name == "origin")
        .or_else(|| on_bitbucket.first());
    Ok(chosen.and_then(|remote| {
        let (workspace, slug) = split_repo_url(&remote.url)?;
        Some(Repo {
            remote: remote.name.clone(),
            workspace,
            slug,
        })
    }))
}

/// Text in an address, like a branch's name or a query: its slashes stay, the rest is
/// escaped.
pub(crate) fn encode(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// The sign-in git uses for Bitbucket's API (an email and an API token) in the repository
/// at `path`, if any: the account its settings choose, or the one git uses when nothing else
/// says.
pub(crate) fn stored_sign_in(path: &Path) -> Option<Credential> {
    Git::find(path.to_owned())
        .ok()?
        .repo_credential(&api().host, None)
}

/// A request to the API, with the sign-in when there is one.
pub(crate) fn request(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    sign_in: Option<&Credential>,
) -> reqwest::RequestBuilder {
    let request = client
        .request(method, url)
        .header("Accept", "application/json");
    match sign_in {
        Some(sign_in) => request.basic_auth(&sign_in.username, Some(&sign_in.password)),
        None => request,
    }
}

/// When Bitbucket may be asked again, after it said there were too many requests.
static QUIET_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);

/// What to say while Bitbucket is left alone, or None when it can be asked.
fn waiting() -> Option<Error> {
    let until = (*QUIET_UNTIL.lock().unwrap_or_else(|e| e.into_inner()))?;
    let left = until.checked_duration_since(Instant::now())?;
    let minutes = left.as_secs().div_ceil(60).max(1);
    Some(
        format!(
            "Bitbucket asked Tributary to slow down (it allows 1,000 requests an hour): it asks again in {minutes} minute{}.",
            if minutes == 1 { "" } else { "s" }
        )
        .into(),
    )
}

/// Bitbucket said there were too many requests: leave it alone for as long as it says, or
/// a few minutes.
fn slow_down(response: &reqwest::Response) -> Error {
    let wait = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<u64>().ok())
        .map(Duration::from_secs)
        .unwrap_or(SLOW_DOWN)
        .clamp(Duration::from_secs(30), Duration::from_secs(3600));
    *QUIET_UNTIL.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + wait);
    waiting().unwrap_or_else(|| "Bitbucket asked Tributary to slow down.".into())
}

/// Couldn't reach Bitbucket at all.
pub(crate) fn unreachable(error: &reqwest::Error) -> Error {
    format!("Couldn't reach Bitbucket ({error})").into()
}

/// Send `request`, unless Bitbucket is being left alone; a 429 starts that.
pub(crate) async fn send_request(request: reqwest::RequestBuilder) -> Result<reqwest::Response> {
    if let Some(error) = waiting() {
        return Err(error);
    }
    let response = request.send().await.map_err(|e| unreachable(&e))?;
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(slow_down(&response));
    }
    Ok(response)
}

/// A GET from the API: signed in, then without the sign-in when Bitbucket turns it down (an
/// expired token, say), as a public repository still answers.
pub(crate) async fn get(
    client: &reqwest::Client,
    url: &str,
    sign_in: Option<&Credential>,
) -> Result<reqwest::Response> {
    let answer = send_request(request(client, reqwest::Method::GET, url, sign_in)).await?;
    if answer.status() == reqwest::StatusCode::UNAUTHORIZED && sign_in.is_some() {
        return send_request(request(client, reqwest::Method::GET, url, None)).await;
    }
    Ok(answer)
}

/// A GET of something the API gives as it is rather than as JSON, like a step's log, which
/// Bitbucket sends as `application/octet-stream`: signed in, then without the sign-in when
/// Bitbucket turns it down, as `get` does.
pub(crate) async fn get_file(
    client: &reqwest::Client,
    url: &str,
    sign_in: Option<&Credential>,
) -> Result<reqwest::Response> {
    let ask = |sign_in: Option<&Credential>| {
        let request = client
            .get(url)
            .header("Accept", "application/octet-stream, text/plain, */*");
        match sign_in {
            Some(sign_in) => request.basic_auth(&sign_in.username, Some(&sign_in.password)),
            None => request,
        }
    };
    let answer = send_request(ask(sign_in)).await?;
    if answer.status() == reqwest::StatusCode::UNAUTHORIZED && sign_in.is_some() {
        return send_request(ask(None)).await;
    }
    Ok(answer)
}

/// A GET from the API read as JSON, or None when Bitbucket doesn't give it.
pub(crate) async fn get_json<T: serde::de::DeserializeOwned>(
    client: &reqwest::Client,
    url: &str,
    sign_in: Option<&Credential>,
) -> Option<T> {
    let answer = get(client, url, sign_in).await.ok()?;
    if !answer.status().is_success() {
        return None;
    }
    answer.json().await.ok()
}

/// A page of a list, as Bitbucket gives it.
#[derive(Deserialize)]
pub(crate) struct Page<T> {
    #[serde(default = "Vec::new")]
    pub(crate) values: Vec<T>,
    /// The next page's address, when there's more.
    #[serde(default)]
    pub(crate) next: Option<String>,
    /// How many there are in all, when Bitbucket says.
    #[serde(default)]
    pub(crate) size: Option<u64>,
}

/// Up to `most` pages of a list, from `url` on, following each page's `next`; or what went
/// wrong while trying `doing` (like "list the comments").
pub(crate) async fn all_pages<T: serde::de::DeserializeOwned>(
    client: &reqwest::Client,
    url: &str,
    sign_in: Option<&Credential>,
    most: usize,
    doing: &str,
) -> Result<Vec<T>> {
    let mut found = Vec::new();
    let mut next = Some(url.to_owned());
    for _ in 0..most {
        let Some(url) = next.take() else {
            break;
        };
        let response = get(client, &url, sign_in).await?;
        let status = response.status();
        if !status.is_success() {
            let body: Value = response.json().await.unwrap_or_default();
            return Err(explain(status, &body, doing, sign_in.is_some()));
        }
        let page: Page<T> = response
            .json()
            .await
            .map_err(|e| format!("Couldn't read Bitbucket's answer ({e})"))?;
        found.extend(page.values);
        next = page.next.filter(|next| next.starts_with(&api().root));
    }
    Ok(found)
}

/// An answer to something sent: its status, its `Location` (where to follow a merge that
/// takes a while) and its body.
pub(crate) struct Sent {
    pub(crate) status: reqwest::StatusCode,
    pub(crate) location: Option<String>,
    pub(crate) body: Value,
}

/// Send `body` to the API with `method`, signed in, and read the answer, or say what went
/// wrong while trying `doing` (like "merge it").
pub(crate) async fn send(
    sign_in: &Credential,
    method: reqwest::Method,
    url: &str,
    body: Value,
    doing: &str,
) -> Result<Sent> {
    let client = client()?;
    let request = request(&client, method, url, Some(sign_in));
    let request = if body.is_null() {
        request
    } else {
        request.json(&body)
    };
    let response = send_request(request).await?;
    let status = response.status();
    let location = response
        .headers()
        .get(reqwest::header::LOCATION)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let text = response.text().await.unwrap_or_default();
    let answer: Value = serde_json::from_str(&text).unwrap_or_default();
    if status.is_success() {
        return Ok(Sent {
            status,
            location,
            body: answer,
        });
    }
    Err(explain(status, &answer, doing, true))
}

/// The sign-in, or what to do without one: writing anything needs it.
pub(crate) fn needs_sign_in(sign_in: Option<Credential>) -> Result<Credential> {
    sign_in.ok_or_else(|| {
        "Sign in to Bitbucket first (Settings, Accounts), or open it on Bitbucket.".into()
    })
}

/// How a build went, by its state: "SUCCESSFUL", "FAILED", "INPROGRESS" or "STOPPED".
pub(crate) fn status_state(state: &str) -> Option<CheckState> {
    match state {
        "SUCCESSFUL" => Some(CheckState::Success),
        "FAILED" => Some(CheckState::Failure),
        "INPROGRESS" => Some(CheckState::Pending),
        "STOPPED" => Some(CheckState::Cancelled),
        _ => None,
    }
}

#[cfg(test)]
mod tests;
