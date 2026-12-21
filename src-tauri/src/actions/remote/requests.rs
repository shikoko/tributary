//! Fetching a pull or merge request's commits, kept under `refs/tributary/requests/` for a
//! while (see `remote`).

use gix::bstr::ByteSlice;

use crate::actions::support::now_millis;
use crate::error::Result;
use crate::git::{Git, Progress};
use crate::github::Forge;
use crate::said::said;

/// Where a pull (or merge) request's own commits are kept once fetched:
/// `refs/tributary/requests/<millis>/<remote>/<number>`. Its branch can be on a fork, which
/// isn't one of this repository's remotes, so it has no remote branch to keep them.
pub(in crate::actions) const REQUESTS: &str = "refs/tributary/requests/";

/// How long they're kept.
const REQUEST_DAYS: i64 = 30;

/// A pull (or merge) request to fetch: see [`fetch_request`].
pub(in crate::actions) struct RequestToFetch {
    pub(in crate::actions) remote: String,
    pub(in crate::actions) number: u64,
    pub(in crate::actions) forge: Forge,
    pub(in crate::actions) base: String,
    pub(in crate::actions) branch: Option<String>,
}

/// Whether `name` is a branch's name, never read as one of git's options.
fn branch_name(git: &Git, name: &str) -> bool {
    !name.starts_with('-') && git.run(&["check-ref-format", "--branch", name]).is_ok()
}

/// Fetch pull (or merge) request `number`'s own commits from `remote`, the remote it's on,
/// with `base`, the branch it goes into. The site keeps each one's commits there, under
/// `refs/pull/<number>/head` on GitHub and `refs/merge-requests/<number>/head` on GitLab,
/// even when its branch is on a fork. Bitbucket keeps no such ref: its branch is fetched.
pub(in crate::actions) fn fetch_request(
    repo: &gix::Repository,
    git: &Git,
    request: RequestToFetch,
    on_progress: &dyn Fn(Progress),
) -> Result<String> {
    let RequestToFetch {
        remote,
        number,
        forge,
        base,
        branch,
    } = request;
    if !repo.remote_names().iter().any(|name| *name == remote) {
        return Err(said!("failed.thisRepositoryHasNoRemoteCalledRemote", remote).into());
    }
    if !branch_name(git, &base) {
        return Err(said!("failed.baseIsntABranchsName", base).into());
    }
    let (theirs, sign) = match forge {
        Forge::GitHub => (format!("refs/pull/{number}/head"), '#'),
        Forge::GitLab => (format!("refs/merge-requests/{number}/head"), '!'),
        Forge::Forgejo => (format!("refs/pull/{number}/head"), '#'),
        Forge::Bitbucket => {
            let branch = branch.ok_or_else(|| said!("failed.whichBranchThePullRequestIsFrom"))?;
            if !branch_name(git, &branch) {
                return Err(said!("failed.branchIsntABranchsName", branch).into());
            }
            (format!("refs/heads/{branch}"), '#')
        }
    };
    let kept = format!("{REQUESTS}{}/{remote}/{number}", now_millis());
    // The branch it goes into updates its remote branch too, as git does for a branch
    // fetched by name from a remote that fetches it anyway.
    git.run_progress(
        &[
            "fetch",
            "--progress",
            remote.as_str(),
            &format!("+{theirs}:{kept}"),
            &format!("refs/heads/{base}"),
        ],
        on_progress,
    )?;
    // Only its newest fetch is kept, and none for longer than a month.
    let cutoff = now_millis() - REQUEST_DAYS * 24 * 3600 * 1000;
    for (reference, (millis, at, at_number)) in request_refs(repo) {
        if reference != kept && (millis < cutoff || (at == remote && at_number == number)) {
            let _ = git.run(&["update-ref", "-d", &reference]);
        }
    }
    Ok(format!("Fetched {sign}{number} from {remote}"))
}

/// The fetched pull requests' refs: each with when it was fetched, its remote and number.
fn request_refs(repo: &gix::Repository) -> Vec<(String, (i64, String, u64))> {
    let Ok(platform) = repo.references() else {
        return Vec::new();
    };
    let Ok(refs) = platform.prefixed(REQUESTS) else {
        return Vec::new();
    };
    refs.flatten()
        .filter_map(|reference| {
            let name = reference.name().as_bstr().to_str_lossy().into_owned();
            let parts = parse_request(&name)?;
            Some((name, parts))
        })
        .collect()
}

/// `refs/tributary/requests/<millis>/<remote>/<number>` → its parts. A remote's name can
/// have slashes in it.
pub(super) fn parse_request(name: &str) -> Option<(i64, String, u64)> {
    let rest = name.strip_prefix(REQUESTS)?;
    let (millis, rest) = rest.split_once('/')?;
    let (remote, number) = rest.rsplit_once('/')?;
    if remote.is_empty() {
        return None;
    }
    Some((
        millis.parse().ok()?,
        remote.to_owned(),
        number.parse().ok()?,
    ))
}
