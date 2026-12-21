//! Bitbucket's API's own shapes for users, commits, branches and pull requests (see `bitbucket`).

use serde::Deserialize;

#[derive(Deserialize)]
pub(crate) struct RawUser {
    #[serde(default)]
    pub(crate) display_name: Option<String>,
    #[serde(default)]
    pub(crate) nickname: Option<String>,
    #[serde(default)]
    pub(crate) uuid: Option<String>,
    #[serde(default)]
    pub(crate) account_id: Option<String>,
}

impl RawUser {
    /// What to call them: their name as Bitbucket shows it.
    pub(crate) fn name(&self) -> String {
        self.display_name
            .clone()
            .or_else(|| self.nickname.clone())
            .unwrap_or_default()
    }
}

/// Someone's name, or "" when they're gone.
pub(crate) fn name_of(user: Option<&RawUser>) -> String {
    user.map(RawUser::name).unwrap_or_default()
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RawName {
    pub(crate) name: String,
}

#[derive(Deserialize)]
pub(crate) struct RawCommit {
    pub(crate) hash: String,
}

#[derive(Deserialize)]
pub(crate) struct RawRepoName {
    pub(crate) full_name: String,
}

#[derive(Deserialize)]
pub(crate) struct RawEnd {
    pub(crate) branch: RawName,
    /// None when its commit is gone.
    #[serde(default)]
    pub(crate) commit: Option<RawCommit>,
    /// None when the repository it's in (a fork) was deleted.
    #[serde(default)]
    pub(crate) repository: Option<RawRepoName>,
}

#[derive(Deserialize)]
pub(crate) struct RawHref {
    pub(crate) href: String,
}

#[derive(Deserialize)]
pub(crate) struct RawPullLinks {
    pub(crate) html: RawHref,
}

#[derive(Deserialize)]
pub(crate) struct RawPull {
    pub(crate) id: u64,
    pub(crate) title: String,
    #[serde(default)]
    pub(crate) draft: bool,
    #[serde(default)]
    pub(crate) author: Option<RawUser>,
    pub(crate) source: RawEnd,
    pub(crate) links: RawPullLinks,
}
