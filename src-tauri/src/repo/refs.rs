//! Branches, remote branches, tags and stashes, and what they track.

use std::collections::{BTreeMap, HashMap};

use gix::ObjectId;
use gix::bstr::ByteSlice;
use serde::Serialize;
use ts_rs::TS;

use crate::links;
use crate::links::WebRemote;

mod counts;
mod urls;

pub(crate) use counts::upstream_counts;
pub(crate) use urls::{remote_https_url, url_has_password, url_host, url_user, url_with_user};

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct HiddenRef {
    pub name: String,
    pub kind: RefKind,
    /// The commit it points to.
    pub commit: String,
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream: Option<String>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Upstream {
    /// Like `origin/main`.
    pub name: String,
    /// Where it points, or `None` if it hasn't been fetched yet.
    pub commit: Option<String>,
}

/// A local branch whose remote branch was rebased elsewhere with its commits: how many of
/// its own commits the remote branch has as the same changes, and how many it hasn't.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Rebased {
    pub in_upstream: u32,
    pub only_here: u32,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RefLabel {
    pub name: String,
    pub kind: RefKind,
    /// `true` for the branch that is checked out.
    pub current: bool,
    /// For a local branch: the remote branch it tracks, like `origin/main`.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream: Option<String>,
    /// For an annotated tag: the id of the tag object itself (`kind` points at its commit).
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    /// For a local branch with an upstream: how far it is ahead of the upstream, and behind
    /// it, along each one's own line (first parents): a merged pull request counts once.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ahead: Option<u32>,
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub behind: Option<u32>,
    /// The same as git counts it (`git status`): every commit, those a merge brought in too.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ahead_commits: Option<u32>,
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub behind_commits: Option<u32>,
    /// For a local branch that has diverged from its remote branch, which was rebased with
    /// some of its commits.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rebased: Option<Rebased>,
}

impl RefLabel {
    /// The full name, like `refs/heads/main`, or `None` for HEAD and stashes.
    pub fn full_name(&self) -> Option<String> {
        let prefix = match self.kind {
            RefKind::Branch => "refs/heads/",
            RefKind::Remote => "refs/remotes/",
            RefKind::Tag => "refs/tags/",
            RefKind::Head | RefKind::Stash => return None,
        };
        Some(format!("{prefix}{}", self.name))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum RefKind {
    /// A detached `HEAD`.
    Head,
    Branch,
    Remote,
    Tag,
    /// A stash entry, like `stash@{0}`.
    Stash,
}

/// Group local branches, remote branches and tags by the commit they point to.
pub(super) fn collect_refs(
    repo: &gix::Repository,
    head_branch: Option<&str>,
) -> HashMap<ObjectId, Vec<RefLabel>> {
    let mut out: HashMap<ObjectId, Vec<RefLabel>> = HashMap::new();
    let Ok(platform) = repo.references() else {
        return out;
    };
    let Ok(iter) = platform.all() else {
        return out;
    };
    // Broken or unreadable refs are skipped rather than failing the whole load.
    for mut reference in iter.flatten() {
        let full_name = reference.name().as_bstr().to_str_lossy().into_owned();
        let (kind, name) = if let Some(name) = full_name.strip_prefix("refs/heads/") {
            (RefKind::Branch, name)
        } else if let Some(name) = full_name.strip_prefix("refs/remotes/") {
            if name.ends_with("/HEAD") {
                continue;
            }
            (RefKind::Remote, name)
        } else if let Some(name) = full_name.strip_prefix("refs/tags/") {
            (RefKind::Tag, name)
        } else {
            continue;
        };
        let direct = reference.target().try_id().map(|id| id.to_owned());
        let Ok(id) = reference.peel_to_id() else {
            continue;
        };
        // An annotated tag points at a tag object, which points at the commit.
        let target = direct
            .filter(|direct| kind == RefKind::Tag && *direct != id.detach())
            .map(|direct| direct.to_string());
        // Tags can point at trees or blobs; only commits belong in the graph.
        let is_commit = repo
            .find_header(id.detach())
            .map(|header| header.kind() == gix::object::Kind::Commit)
            .unwrap_or(false);
        if !is_commit {
            continue;
        }
        let upstream = (kind == RefKind::Branch)
            .then(|| upstream(repo, name).map(|upstream| upstream.name))
            .flatten();
        out.entry(id.detach()).or_default().push(RefLabel {
            current: kind == RefKind::Branch && Some(name) == head_branch,
            name: name.to_owned(),
            kind,
            upstream,
            target,
            ahead: None,
            behind: None,
            ahead_commits: None,
            behind_commits: None,
            rebased: None,
        });
    }
    out
}

/// Branches that live on, and are never offered for pruning.
pub fn is_long_lived_branch(name: &str) -> bool {
    matches!(
        name,
        "main" | "master" | "develop" | "development" | "dev" | "trunk"
    )
}

/// Local branches that track a remote branch which no longer exists.
pub(super) fn gone_branches(repo: &gix::Repository, head_branch: Option<&str>) -> Vec<String> {
    let Ok(platform) = repo.references() else {
        return Vec::new();
    };
    let Ok(branches) = platform.local_branches() else {
        return Vec::new();
    };
    let mut gone: Vec<String> = branches
        .flatten()
        .filter_map(|reference| {
            let full_name = reference.name().as_bstr().to_str_lossy().into_owned();
            let name = full_name.strip_prefix("refs/heads/")?.to_owned();
            if Some(name.as_str()) == head_branch || is_long_lived_branch(&name) {
                return None;
            }
            let upstream = upstream(repo, &name)?;
            upstream.commit.is_none().then_some(name)
        })
        .collect();
    gone.sort();
    gone
}

/// The web pages of the remotes that have one.
pub(crate) fn web_remotes(repo: &gix::Repository) -> Vec<WebRemote> {
    repo.remote_names()
        .iter()
        .filter_map(|name| {
            let remote = repo.find_remote(name.as_bstr()).ok()?;
            let url = remote.url(gix::remote::Direction::Fetch)?;
            let (host, url) = links::web_url(&url.to_bstring().to_str_lossy())?;
            Some(WebRemote {
                name: name.to_str_lossy().into_owned(),
                host,
                url,
            })
        })
        .collect()
}

/// When `FETCH_HEAD` was last written, which every fetch (and pull) does.
pub(super) fn last_fetched(repo: &gix::Repository) -> Option<i64> {
    [repo.git_dir(), repo.common_dir()]
        .iter()
        .find_map(|dir| {
            std::fs::metadata(dir.join("FETCH_HEAD"))
                .ok()?
                .modified()
                .ok()
        })
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|age| age.as_secs() as i64)
}

/// The remote-tracking branch that `branch` pulls from, like `origin/main`.
/// The local branches that push to another remote than the one they pull from (by
/// `branch.<name>.pushRemote` or `remote.pushDefault`), with that remote: by branch name.
pub(crate) fn push_remotes(repo: &gix::Repository) -> BTreeMap<String, String> {
    use gix::remote::Direction;
    let mut out = BTreeMap::new();
    let remotes: Vec<String> = repo
        .remote_names()
        .iter()
        .map(|name| name.to_str_lossy().into_owned())
        .collect();
    if remotes.len() < 2 {
        return out;
    }
    let Ok(platform) = repo.references() else {
        return out;
    };
    let Ok(branches) = platform.local_branches() else {
        return out;
    };
    let name_of = |branch: &str, direction| {
        repo.branch_remote_name(branch, direction)
            .and_then(|name| name.as_bstr().to_str().ok().map(str::to_owned))
    };
    for reference in branches.flatten() {
        let full_name = reference.name().as_bstr().to_str_lossy();
        let Some(branch) = full_name.strip_prefix("refs/heads/") else {
            continue;
        };
        let Some(push) = name_of(branch, Direction::Push) else {
            continue;
        };
        if remotes.contains(&push) && name_of(branch, Direction::Fetch).as_ref() != Some(&push) {
            out.insert(branch.to_owned(), push);
        }
    }
    out
}

pub(crate) fn upstream(repo: &gix::Repository, branch: &str) -> Option<Upstream> {
    let full_name: gix::refs::FullName = format!("refs/heads/{branch}").try_into().ok()?;
    let tracking = repo
        .branch_remote_tracking_ref_name(full_name.as_ref(), gix::remote::Direction::Fetch)?
        .ok()?;
    let name = tracking.as_bstr().to_str_lossy();
    let commit = repo
        .try_find_reference(tracking.as_ref())
        .ok()
        .flatten()
        .and_then(|mut reference| reference.peel_to_id().ok())
        .map(|id| id.to_string());
    Some(Upstream {
        name: name
            .strip_prefix("refs/remotes/")
            .unwrap_or(&name)
            .to_owned(),
        commit,
    })
}
