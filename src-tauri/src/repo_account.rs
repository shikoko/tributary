//! Which of your accounts a repository signs in as, on the site its remote is on (GitHub,
//! GitLab, a Forgejo server like Codeberg, or Bitbucket), when you're signed in to more than
//! one there: your own and your work's, say.
//!
//! It's git's own choice, so pushing from a terminal agrees with Tributary: the account
//! named in the remote's address (`https://maya@github.com/…`), else the one the
//! repository's settings choose (`credential.https://github.com.username`), else the one
//! git uses when nothing else says. When a repository doesn't choose, [`choose`] asks the
//! site, as each of your accounts there, what it may do in it, and sets the one that can
//! push in the repository's settings.

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::accounts::repo_sign_in;
use crate::error::{Error, Result};
use crate::git::Git;
use crate::github::Forge;

mod asking;
mod site;

use asking::ask_each;
use site::Site;

/// One of your accounts, as the interface knows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct KnownAccount {
    /// The site's server, like "github.com", "gitlab.example.com", "codeberg.org" or
    /// "bitbucket.org".
    pub host: String,
    /// The name git keeps its sign-in under: the login, or for Bitbucket, the Atlassian
    /// account's email.
    pub user: String,
    /// The name the site shows, and git signs in to the site's repositories with (on
    /// Bitbucket, the user name).
    pub login: String,
}

/// Where the account a repository signs in as is chosen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ChosenBy {
    /// The remote's address names it (`https://maya@github.com/…`).
    Address,
    /// The repository's own git settings.
    Repository,
    /// Nothing in the repository: the one git uses everywhere else.
    Default,
}

/// The account a repository signs in as.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RepoAccount {
    pub forge: Forge,
    /// What to call the site: "GitHub", "GitLab" (or its server's name), "Codeberg" (or
    /// another Forgejo server's name), "Bitbucket".
    pub site: String,
    /// The site's server, like "github.com": what your accounts there are known by.
    pub host: String,
    /// The repository there, like "acme-studio/notebook".
    pub name: String,
    /// The name git keeps the sign-in it uses here under (see [`KnownAccount::user`]); None
    /// when git keeps none for the site.
    pub user: Option<String>,
    pub chosen_by: ChosenBy,
}

/// What an account may do in a repository.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Access {
    /// The site couldn't be asked, or didn't take the account's sign-in.
    Unknown,
    /// It can't see the repository.
    None,
    /// It can see it, but not push to it.
    Read,
    /// It can push to it.
    Push,
}

/// What one of your accounts may do in the repository.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AccountAccess {
    pub user: String,
    pub access: Access,
}

/// The account a repository signs in as, after [`choose`]: whether it was just chosen, and
/// what each of your accounts on the site may do there, when they were asked.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChosenAccount {
    pub account: RepoAccount,
    /// The account was chosen just now, and set in the repository's settings.
    pub chosen: bool,
    /// What each account may do there; empty when the site wasn't asked.
    pub access: Vec<AccountAccess>,
}

/// The account the repository at `path` signs in as on its site, and where that's chosen;
/// None when no remote is on a site Tributary knows.
pub fn account(path: &Path) -> Result<Option<RepoAccount>> {
    let Some(site) = Site::of(path)? else {
        return Ok(None);
    };
    Ok(Some(current(path, &site)?))
}

fn current(path: &Path, site: &Site) -> Result<RepoAccount> {
    let git = Git::find(path.to_owned())?;
    let host = site.host();
    let api_host = site.api_host();
    let url = crate::repo::remote_https_url(path, site.remote());
    // Bitbucket's address names the user name git pushes with, not the email its API's
    // sign-in is kept under: the repository's settings say that one.
    let named = match site {
        Site::Bitbucket(_) => None,
        _ => url.as_deref().and_then(crate::repo::url_user),
    };
    let (user, chosen_by) = if let Some(user) = named {
        (Some(user), ChosenBy::Address)
    } else if let Some(user) = git.repo_user(&api_host) {
        (Some(user), ChosenBy::Repository)
    } else {
        let used = repo_sign_in(path, site.remote(), &api_host)
            .map(|sign_in| sign_in.username)
            .filter(|user| !user.is_empty());
        (used, ChosenBy::Default)
    };
    Ok(RepoAccount {
        forge: site.forge(),
        site: site.site(),
        host,
        name: site.name(),
        user,
        chosen_by,
    })
}

/// Your accounts on the repository's site, of those the interface knows.
fn on_site<'a>(site: &Site, known: &'a [KnownAccount]) -> Vec<&'a KnownAccount> {
    let host = site.host();
    let mut found: Vec<&KnownAccount> = Vec::new();
    for account in known {
        if account.host.eq_ignore_ascii_case(&host)
            && !found.iter().any(|other| other.user == account.user)
        {
            found.push(account);
        }
    }
    found
}

/// When the repository at `path` doesn't choose which account it signs in as, and you're
/// signed in to more than one on its site (of `known`), ask the site what each may do there,
/// and set the best in the repository's settings: one that can push, else one that can see
/// it; of those, the one named like its owner, else the one git uses already, else the
/// first. Left as it is when none can see it, or the site can't be asked.
pub async fn choose(path: &Path, known: &[KnownAccount]) -> Result<Option<ChosenAccount>> {
    let (site, account) = {
        let path = path.to_owned();
        tauri::async_runtime::spawn_blocking(move || -> Result<Option<(Site, RepoAccount)>> {
            let Some(site) = Site::of(&path)? else {
                return Ok(None);
            };
            let account = current(&path, &site)?;
            Ok(Some((site, account)))
        })
        .await
        .map_err(|e| Error::Message(e.to_string()))??
    }
    .map_or((None, None), |(site, account)| (Some(site), Some(account)));
    let (Some(site), Some(account)) = (site, account) else {
        return Ok(None);
    };
    let accounts = on_site(&site, known);
    if account.chosen_by != ChosenBy::Default || accounts.len() < 2 {
        return Ok(Some(ChosenAccount {
            account,
            chosen: false,
            access: Vec::new(),
        }));
    }
    let access = ask_each(&site, &accounts).await;
    let candidates: Vec<(&KnownAccount, Access)> = accounts
        .iter()
        .copied()
        .zip(access.iter().map(|found| found.access))
        .collect();
    let Some(best) = best(&candidates, &site.owner(), account.user.as_deref()) else {
        return Ok(Some(ChosenAccount {
            account,
            chosen: false,
            access,
        }));
    };
    let best = best.clone();
    let path_owned = path.to_owned();
    let account = tauri::async_runtime::spawn_blocking(move || {
        let site = Site::of(&path_owned)?.ok_or("The repository's remote went away.")?;
        set_in_settings(&path_owned, &site, &best)?;
        current(&path_owned, &site)
    })
    .await
    .map_err(|e| Error::Message(e.to_string()))??;
    Ok(Some(ChosenAccount {
        account,
        chosen: true,
        access,
    }))
}

/// The account to choose of `candidates`, with what each may do: see [`choose`].
fn best<'a>(
    candidates: &[(&'a KnownAccount, Access)],
    owner: &str,
    used: Option<&str>,
) -> Option<&'a KnownAccount> {
    let top = candidates.iter().map(|(_, access)| *access).max()?;
    if top < Access::Read {
        return None;
    }
    let able: Vec<&KnownAccount> = candidates
        .iter()
        .filter(|(_, access)| *access == top)
        .map(|(account, _)| *account)
        .collect();
    able.iter()
        .find(|account| account.login.eq_ignore_ascii_case(owner))
        .or_else(|| {
            able.iter()
                .find(|account| Some(account.user.as_str()) == used)
        })
        .or_else(|| able.first())
        .copied()
}

/// What each of your accounts on the repository's site (of `known`) may do in it.
pub async fn access(path: &Path, known: &[KnownAccount]) -> Result<Vec<AccountAccess>> {
    let path = path.to_owned();
    let Some(site) = tauri::async_runtime::spawn_blocking(move || Site::of(&path))
        .await
        .map_err(|e| Error::Message(e.to_string()))??
    else {
        return Ok(Vec::new());
    };
    let accounts = on_site(&site, known);
    Ok(ask_each(&site, &accounts).await)
}

/// Sign in to the repository at `path` as `account` from now on: in its settings, and in
/// its remote's address when that names an account (which git would go by first).
pub fn set(path: &Path, account: &KnownAccount) -> Result<RepoAccount> {
    let site = Site::of(path)?.ok_or(
        "This repository's remotes aren't on GitHub, GitLab, Bitbucket, or a Forgejo or Gitea server.",
    )?;
    if !account.host.eq_ignore_ascii_case(&site.host()) {
        return Err(format!("That account is on {}, not {}.", account.host, site.site()).into());
    }
    set_in_settings(path, &site, account)?;
    current(path, &site)
}

/// Sign in to the repository at `path` as the one of `accounts` on its site, when there is
/// one: what an identity does. None when its remotes aren't on a site, or none is there.
pub fn use_one_of(path: &Path, accounts: &[KnownAccount]) -> Result<Option<KnownAccount>> {
    if accounts.is_empty() {
        return Ok(None);
    }
    let Some(site) = Site::of(path)? else {
        return Ok(None);
    };
    let host = site.host();
    let Some(account) = accounts
        .iter()
        .find(|account| account.host.eq_ignore_ascii_case(&host))
    else {
        return Ok(None);
    };
    set_in_settings(path, &site, account)?;
    Ok(Some(account.clone()))
}

/// Set `account` in the repository's settings (for Bitbucket, git's user name and the API's
/// email), and in the address of the site's remote when that names one.
fn set_in_settings(path: &Path, site: &Site, account: &KnownAccount) -> Result<()> {
    let git = Git::find(path.to_owned())?;
    match site {
        Site::Bitbucket(_) => {
            git.set_repo_user(&site.api_host(), &account.user)?;
            git.set_repo_user(&site.host(), &account.login)?;
        }
        _ => git.set_repo_user(&site.host(), &account.user)?,
    }
    let remote = site.remote();
    let host = site.host();
    for push in [false, true] {
        let url = if push {
            push_url(&git, remote)
        } else {
            crate::repo::remote_https_url(path, remote)
        };
        let Some(url) = url else { continue };
        let on_site = crate::repo::url_host(&url).is_some_and(|on| on.eq_ignore_ascii_case(&host));
        if !on_site || crate::repo::url_user(&url).is_none() {
            continue;
        }
        if crate::repo::url_has_password(&url) {
            return Err(format!(
                "The address of {remote} has a password in it, which git signs in with: take it out in Repository settings, Remotes."
            )
            .into());
        }
        let Some(changed) = crate::repo::url_with_user(&url, Some(&account.login)) else {
            continue;
        };
        if changed != url {
            let mut args = vec!["remote", "set-url"];
            if push {
                args.push("--push");
            }
            args.extend(["--", remote, &changed]);
            git.run(&args)?;
        }
    }
    Ok(())
}

/// The remote's own push address, when it has one and it's an HTTPS one.
fn push_url(git: &Git, remote: &str) -> Option<String> {
    let (code, out) = git
        .run_status(&["config", "--get", &format!("remote.{remote}.pushurl")])
        .ok()?;
    let url = out.trim();
    (code == Some(0) && url.len() > 8 && url[..8].eq_ignore_ascii_case("https://"))
        .then(|| url.to_owned())
}

#[cfg(test)]
mod tests;
