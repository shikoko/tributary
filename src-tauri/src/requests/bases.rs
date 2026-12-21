//! The branches a new request could go into, and the one to suggest: the long-lived branch
//! it was most likely made from (see `requests`).

use std::path::Path;

use crate::error::Result;
use crate::git::Git;

/// The branches of `remote` a request for `branch` could go into (by their names there), and
/// the one to start on: the long-lived branch it was made from, else the remote's default
/// branch. `local` is the local branch, when there is one.
pub fn request_bases(
    path: &Path,
    remote: &str,
    branch: &str,
    local: Option<&str>,
) -> Result<(Vec<String>, Option<String>)> {
    let repo = crate::repo::open(path)?;
    let git = Git::find(path.to_owned())?;
    Ok(bases_for(&repo, &git, remote, branch, local))
}

pub(super) fn bases_for(
    repo: &gix::Repository,
    git: &Git,
    remote: &str,
    branch: &str,
    local: Option<&str>,
) -> (Vec<String>, Option<String>) {
    let (bases, default) = remote_branches(repo, remote);
    let head = match local {
        Some(local) => format!("refs/heads/{local}"),
        None => format!("refs/remotes/{remote}/{branch}"),
    };
    let distances = long_lived_distances(git, remote, branch, &head, default.as_deref());
    let base = closest_base(&distances, default.as_deref()).or(default);
    (bases, base)
}

/// Branches that stay, which requests go into: the ones a request's window can start on
/// besides the remote's default branch. Others, like another feature branch, aren't
/// suggested: one made from this branch would look closest.
pub(super) fn long_lived(name: &str) -> bool {
    matches!(
        name,
        "main"
            | "master"
            | "develop"
            | "development"
            | "dev"
            | "trunk"
            | "next"
            | "staging"
            | "stable"
    ) || name.starts_with("release")
}

/// How far one of the remote's branches is from the branch a request is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Distance {
    /// Its name on the remote.
    pub name: String,
    /// The commits the branch has that it doesn't: what a request into it would bring.
    pub brings: u32,
    /// The commits it has that the branch doesn't.
    pub extra: u32,
}

/// How far `remote`'s long-lived branches (and its default one) are from `head`, the most
/// recently changed first, at most a dozen.
fn long_lived_distances(
    git: &Git,
    remote: &str,
    branch: &str,
    head: &str,
    default: Option<&str>,
) -> Vec<Distance> {
    let prefix = format!("refs/remotes/{remote}/");
    let Ok(listed) = git.run(&[
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname)",
        &prefix,
    ]) else {
        return Vec::new();
    };
    listed
        .lines()
        .filter_map(|line| line.strip_prefix(&prefix))
        .filter(|name| {
            *name != branch && *name != "HEAD" && (long_lived(name) || Some(*name) == default)
        })
        .take(12)
        .filter_map(|name| {
            let counts = git
                .run(&[
                    "rev-list",
                    "--left-right",
                    "--count",
                    &format!("{prefix}{name}...{head}"),
                ])
                .ok()?;
            let (extra, brings) = counts.trim().split_once('\t')?;
            Some(Distance {
                name: name.to_owned(),
                brings: brings.parse().ok()?,
                extra: extra.parse().ok()?,
            })
        })
        .collect()
}

/// The branch a request is most likely meant to go into: the one it brings the fewest
/// commits into, which it was made from, of those it brings any into. Ties go to `default`
/// (the remote's default branch), then to the one with the fewest commits the branch
/// doesn't have, then by name. None when it brings nothing into any of them.
pub fn closest_base(distances: &[Distance], default: Option<&str>) -> Option<String> {
    distances
        .iter()
        .filter(|distance| distance.brings > 0)
        .min_by(|a, b| {
            a.brings
                .cmp(&b.brings)
                .then_with(|| {
                    (Some(b.name.as_str()) == default).cmp(&(Some(a.name.as_str()) == default))
                })
                .then_with(|| a.extra.cmp(&b.extra))
                .then_with(|| a.name.cmp(&b.name))
        })
        .map(|distance| distance.name.clone())
}

/// The branches of `remote` (by their names there), and its default one: what its HEAD
/// points at, or else main, master, develop or trunk.
fn remote_branches(repo: &gix::Repository, remote: &str) -> (Vec<String>, Option<String>) {
    let prefix = format!("refs/remotes/{remote}/");
    let mut names: Vec<String> = repo
        .references()
        .ok()
        .and_then(|references| {
            references.prefixed(prefix.as_str()).ok().map(|iter| {
                iter.filter_map(Result::ok)
                    .map(|reference| reference.name().as_bstr().to_string())
                    .filter_map(|full| full.strip_prefix(&prefix).map(str::to_owned))
                    .filter(|name| name != "HEAD")
                    .collect()
            })
        })
        .unwrap_or_default();
    names.sort();
    let head = repo
        .try_find_reference(format!("{prefix}HEAD").as_str())
        .ok()
        .flatten()
        .and_then(|reference| match reference.target() {
            gix::refs::TargetRef::Symbolic(name) => name
                .as_bstr()
                .to_string()
                .strip_prefix(&prefix)
                .map(str::to_owned),
            gix::refs::TargetRef::Object(_) => None,
        });
    let base = head.filter(|name| names.contains(name)).or_else(|| {
        ["main", "master", "develop", "trunk"]
            .iter()
            .find(|name| names.iter().any(|n| n == *name))
            .map(|name| (*name).to_owned())
    });
    (names, base)
}
