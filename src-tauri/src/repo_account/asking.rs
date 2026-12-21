//! Asking the site, as each of your accounts, what it may do in a repository (see
//! `repo_account`).

use crate::accounts::gitlab_get;
use crate::error::Result;
use crate::git::Credential;

use super::{Access, AccountAccess, KnownAccount, Site};

/// Ask the site, as each of `accounts`, what it may do in the repository: one after another,
/// as there are only a few, each a request or two.
pub(super) async fn ask_each(site: &Site, accounts: &[&KnownAccount]) -> Vec<AccountAccess> {
    let mut found = Vec::with_capacity(accounts.len());
    for account in accounts {
        let access = match sign_in(site, account).await {
            Some(sign_in) => ask(site, &sign_in).await.unwrap_or(Access::Unknown),
            None => Access::Unknown,
        };
        found.push(AccountAccess {
            user: account.user.clone(),
            access,
        });
    }
    found
}

/// The sign-in git keeps for `account` on the site's API.
async fn sign_in(site: &Site, account: &KnownAccount) -> Option<Credential> {
    let host = site.api_host();
    let user = account.user.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::accounts::git()
            .ok()?
            .stored_credential_as(&host, Some(&user))
    })
    .await
    .ok()
    .flatten()
}

/// What the account signed in with `sign_in` may do in the repository, as the site says.
async fn ask(site: &Site, sign_in: &Credential) -> Result<Access> {
    let status_access = |status: u16| match status {
        401 => Some(Access::Unknown),
        403 | 404 => Some(Access::None),
        200..=299 => None,
        _ => Some(Access::Unknown),
    };
    match site {
        Site::GitHub { full_name, .. } => {
            let client = crate::github::client()?;
            let url = crate::github::url(&format!("/repos/{full_name}"));
            let response = crate::github::api_request(&client, url, Some(&sign_in.password))
                .send()
                .await
                .map_err(|e| format!("Couldn't reach GitHub ({e})"))?;
            if let Some(access) = status_access(response.status().as_u16()) {
                return Ok(access);
            }
            let body: serde_json::Value = response.json().await.unwrap_or_default();
            Ok(github_access(&body))
        }
        Site::GitLab { project, .. } => {
            let client = crate::github::client()?;
            let mut last = Access::Unknown;
            for bearer in [false, true] {
                let response = gitlab_get(&client, &project.api, &sign_in.password, bearer).await?;
                let status = response.status().as_u16();
                if status == 401 {
                    continue;
                }
                if let Some(access) = status_access(status) {
                    return Ok(access);
                }
                let body: serde_json::Value = response.json().await.unwrap_or_default();
                last = gitlab_access(&body);
                break;
            }
            Ok(last)
        }
        Site::Forgejo(repo) => {
            let client = crate::github::client()?;
            let response =
                crate::forgejo::request(&client, reqwest::Method::GET, &repo.api(), Some(sign_in))
                    .send()
                    .await
                    .map_err(|e| crate::forgejo::unreachable(repo, &e))?;
            if let Some(access) = status_access(response.status().as_u16()) {
                return Ok(access);
            }
            let body: serde_json::Value = response.json().await.unwrap_or_default();
            Ok(github_access(&body))
        }
        Site::Bitbucket(repo) => {
            let client = crate::bitbucket::client()?;
            let get = |url: String| {
                crate::bitbucket::send_request(crate::bitbucket::request(
                    &client,
                    reqwest::Method::GET,
                    &url,
                    Some(sign_in),
                ))
            };
            let response = get(repo.api()).await?;
            if let Some(access) = status_access(response.status().as_u16()) {
                return Ok(access);
            }
            // Those you can push to are listed as a contributor's, in its workspace.
            let root = crate::bitbucket::api().root;
            let query = crate::bitbucket::encode(&format!("slug=\"{}\"", repo.slug));
            let url = format!(
                "{root}/repositories/{}?role=contributor&q={query}&fields=values.slug",
                repo.workspace
            );
            let response = get(url).await?;
            if !response.status().is_success() {
                return Ok(Access::Read);
            }
            let body: serde_json::Value = response.json().await.unwrap_or_default();
            let listed = body
                .get("values")
                .and_then(serde_json::Value::as_array)
                .is_some_and(|values| !values.is_empty());
            Ok(if listed { Access::Push } else { Access::Read })
        }
    }
}

/// From GitHub's (or a Forgejo server's) answer for a repository: what you may do in it.
pub(super) fn github_access(body: &serde_json::Value) -> Access {
    let allowed = |what: &str| {
        body.pointer(&format!("/permissions/{what}"))
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false)
    };
    if allowed("push") || allowed("admin") || allowed("maintain") {
        Access::Push
    } else {
        Access::Read
    }
}

/// From GitLab's answer for a project: what you may do in it. Developers (30) and up push.
pub(super) fn gitlab_access(body: &serde_json::Value) -> Access {
    let level = |of: &str| {
        body.pointer(&format!("/permissions/{of}/access_level"))
            .and_then(serde_json::Value::as_u64)
            .unwrap_or(0)
    };
    if level("project_access").max(level("group_access")) >= 30 {
        Access::Push
    } else {
        Access::Read
    }
}
