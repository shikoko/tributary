//! Reading a repository with gix (pure Rust, no git needed): its history, refs,
//! uncommitted changes, per-commit details and working trees.

mod bisect;
mod compare;
mod conflicts;
mod details;
mod operation;
mod reflog;
mod refs;
mod remotes;
mod snapshot;
mod status;
mod summary;
mod versions;
mod worktrees;

use std::path::Path;

use crate::error::{Error, Result};

pub use bisect::Bisect;
pub use compare::{Comparison, MissingCommits, compare, missing};
pub use conflicts::{ConflictKind, ConflictedFile, FixedWith, MAX_CONFLICT_BYTES};
pub(crate) use conflicts::{
    count_marks, has_unfixed_conflicts, left_as_ours, mergeable_text, sides_swapped,
};
pub use details::{CommitDetails, CommitSignature, Person, SignatureStatus, details};
pub(crate) use operation::operation_under_way;
pub use operation::{
    EDITING_MARKER, EditingCommit, Operation, OperationKind, OperationProgress, editing,
};
pub use reflog::{ReflogEntry, reflog};
pub use refs::{HiddenRef, Rebased, RefKind, RefLabel, Upstream, is_long_lived_branch};
pub(crate) use refs::{
    remote_https_url, url_has_password, url_host, url_user, url_with_user, web_remotes,
};
pub use remotes::{NewCommits, RemoteState, commits_between, remote_state};
pub use snapshot::{
    CommitRow, Identity, LoadOptions, MAX_LIMIT, RepoSnapshot, RowKind, WORKTREE_ID, WslRepository,
    load, load_with,
};
pub(crate) use status::worktree_status;
pub use status::{
    FileChange, FileStatus, NEW_FOLDER_FILES_LISTED, WorktreeStatus, submodules_as_before_editing,
    uncommitted_changes,
};
pub use summary::{RepoSummary, summary};
pub(crate) use versions::{Versions, differences, versions_in};
pub use worktrees::{Worktree, worktrees};

/// The repository at `path`, or in a folder above it, as gix reads it. Everything that reads
/// a repository with gix opens it here (or with [`open_at`]), so that one inside WSL is
/// read as its git reads it.
///
/// gix trusts a repository less when its folder belongs to someone else, and then leaves out
/// its own settings (`.git/config`): its remotes, where each branch pulls from and pushes
/// to. A folder inside WSL, opened from Windows, belongs to the distribution's user rather
/// than to Windows' one. When the distribution's git is the one that runs there (see
/// [`crate::git::wsl`]), that git decides whether the repository can be used, as it does in
/// a terminal there, so it's trusted here too.
///
/// A link on a Windows drive that leads into WSL (`C:\sources\notebook`) opens the repository
/// where it leads: that's its path from then on, for everything Tributary does there.
#[expect(
    clippy::disallowed_methods,
    reason = "the one place that calls gix::discover"
)]
pub(crate) fn discover(path: &Path) -> gix::Result<gix::Repository> {
    let real = crate::git::wsl::through_link(path);
    let path = real.as_deref().unwrap_or(path);
    match trust(path) {
        Some(trust) => gix::discover_opts(
            path,
            gix::discover::upwards::Options {
                trust: gix::discover::upwards::TrustPolicy::Assume(trust),
                ..Default::default()
            },
            gix::open::Options::default_for_level(trust).with_enforced_trust(trust),
        ),
        None => gix::discover(path),
    }
}

/// The repository at `path` itself, its working tree or its git directory, without looking
/// in the folders above it: trusted as [`discover`] trusts it.
#[expect(
    clippy::disallowed_methods,
    reason = "the one place that calls gix::open"
)]
pub(crate) fn open_at(path: &Path) -> gix::Result<gix::Repository> {
    let real = crate::git::wsl::through_link(path);
    let path = real.as_deref().unwrap_or(path);
    match trust(path) {
        Some(trust) => gix::open_opts(
            path,
            gix::open::Options::default_for_level(trust).with_enforced_trust(trust),
        ),
        None => gix::open(path),
    }
}

/// How far to trust the repository at `path` whatever its folder's owner: fully inside WSL
/// when the distribution's git runs there. None leaves it to gix, which goes by the owner
/// and `safe.directory`, as Git for Windows does where it runs instead.
fn trust(path: &Path) -> Option<gix::sec::Trust> {
    matches!(crate::git::wsl::inside(path), Some(Ok(_))).then_some(gix::sec::Trust::Full)
}

pub(crate) fn open(path: &Path) -> Result<gix::Repository, Error> {
    let mut repo = discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    // Commits are looked up more than once while walking; a cache makes that cheap.
    repo.object_cache_size_if_unset(64 * 1024 * 1024);
    Ok(repo)
}
