//! The site a repository's remote is on, as its accounts are known there (see `repo_account`).

use std::path::Path;

use crate::error::Result;
use crate::github::Forge;

/// The repository's site, from its remote (origin when there's one on a site, as for pull
/// requests).
pub(super) enum Site {
    GitHub {
        remote: String,
        full_name: String,
    },
    GitLab {
        project: crate::gitlab::Project,
        name: String,
    },
    Forgejo(crate::forgejo::Repo),
    Bitbucket(crate::bitbucket::Repo),
}

impl Site {
    pub(super) fn of(path: &Path) -> Result<Option<Site>> {
        if let Some((remote, full_name)) = crate::github::github_repository(path)? {
            return Ok(Some(Site::GitHub { remote, full_name }));
        }
        if let Some(project) = crate::gitlab::gitlab_project(path)? {
            let name = crate::repo::open(path)
                .ok()
                .and_then(|repo| {
                    crate::repo::web_remotes(&repo)
                        .into_iter()
                        .find(|remote| remote.name == project.remote)
                })
                .and_then(|remote| {
                    let rest = remote.url.split_once("://")?.1;
                    Some(rest.split_once('/')?.1.to_owned())
                })
                .unwrap_or_default();
            return Ok(Some(Site::GitLab { project, name }));
        }
        if let Some(repo) = crate::forgejo::forgejo_repo(path)? {
            return Ok(Some(Site::Forgejo(repo)));
        }
        Ok(crate::bitbucket::bitbucket_repo(path)?.map(Site::Bitbucket))
    }

    pub(super) fn forge(&self) -> Forge {
        match self {
            Site::GitHub { .. } => Forge::GitHub,
            Site::GitLab { .. } => Forge::GitLab,
            Site::Forgejo(_) => Forge::Forgejo,
            Site::Bitbucket(_) => Forge::Bitbucket,
        }
    }

    /// The server git signs in to for pushing: what your accounts there are known by.
    pub(super) fn host(&self) -> String {
        match self {
            Site::GitHub { .. } => crate::github::HOST.to_owned(),
            Site::GitLab { project, .. } => project.host.clone(),
            Site::Forgejo(repo) => repo.host.clone(),
            Site::Bitbucket(_) => crate::bitbucket::HOST.to_owned(),
        }
    }

    /// The server the site's API signs in to, when it isn't the same (Bitbucket's).
    pub(super) fn api_host(&self) -> String {
        match self {
            Site::Bitbucket(_) => crate::bitbucket::api().host,
            _ => self.host(),
        }
    }

    pub(super) fn site(&self) -> String {
        match self {
            Site::GitHub { .. } => "GitHub".to_owned(),
            Site::GitLab { project, .. } if project.host == "gitlab.com" => "GitLab".to_owned(),
            Site::GitLab { project, .. } => project.host.clone(),
            Site::Forgejo(repo) => repo.site(),
            Site::Bitbucket(_) => crate::bitbucket::SITE.to_owned(),
        }
    }

    pub(super) fn remote(&self) -> &str {
        match self {
            Site::GitHub { remote, .. } => remote,
            Site::GitLab { project, .. } => &project.remote,
            Site::Forgejo(repo) => &repo.remote,
            Site::Bitbucket(repo) => &repo.remote,
        }
    }

    pub(super) fn name(&self) -> String {
        match self {
            Site::GitHub { full_name, .. } => full_name.clone(),
            Site::GitLab { name, .. } => name.clone(),
            Site::Forgejo(repo) => repo.full_name.clone(),
            Site::Bitbucket(repo) => repo.full_name(),
        }
    }

    /// Who owns the repository: its first part, like "acme-studio".
    pub(super) fn owner(&self) -> String {
        let name = self.name();
        name.split('/').next().unwrap_or_default().to_owned()
    }
}
