//! Uncommitted changes put aside while history is rewritten, and put back when it's done or
//! given up (see `history`).

use crate::actions::stash::stash_top;
use crate::error::Result;
use crate::git::Git;
use crate::said::said;

/// While a commit is being edited: the stashes holding the uncommitted changes put aside for
/// it (from before it was edited, then any left out of it when it's saved), one id a line,
/// put back when the rebase is over, done or given up. It lives in the rebase's own folder,
/// so it goes with it.
const PUT_ASIDE: &str = "rebase-merge/tributary-put-aside";

/// What's said when changes put aside can't all be put back.
pub(super) const CLASHED: &str =
    "Some of your uncommitted changes clash with how things are now, so they're in the stash list";

/// [`CLASHED`] after a message, when changes put aside couldn't all be put back.
pub(in crate::actions) fn clashed(put_back: Option<bool>) -> String {
    if put_back == Some(false) {
        format!(". {CLASHED}")
    } else {
        String::new()
    }
}

/// A rebase is in progress (or stopped).
pub(super) fn rebasing(repo: &gix::Repository) -> bool {
    repo.git_dir().join("rebase-merge").exists()
}

/// Put every uncommitted change aside, new files too, in a stash called `message`: its id,
/// or nothing when there was nothing to put aside.
pub(super) fn put_aside(git: &Git, message: &str) -> Result<Option<String>> {
    // A submodule checked out elsewhere stays as it is: stashing doesn't move it.
    if git
        .run(&["status", "--porcelain", "--ignore-submodules=all"])?
        .trim()
        .is_empty()
    {
        return Ok(None);
    }
    let before = stash_top(git).map(|top| top.trim().to_owned());
    git.run(&[
        "stash",
        "push",
        "--quiet",
        "--include-untracked",
        "--message",
        message,
    ])?;
    Ok(stash_top(git)
        .map(|top| top.trim().to_owned())
        .filter(|top| Some(top) != before.as_ref()))
}

/// Remember a stash put aside while editing a commit (see [`PUT_ASIDE`]).
pub(super) fn note_put_aside(repo: &gix::Repository, id: &str) -> Result<()> {
    use std::io::Write as _;
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(repo.git_dir().join(PUT_ASIDE))
        .and_then(|mut file| writeln!(file, "{id}"))
        .map_err(|e| format!("Could not put your changes aside: {e}").into())
}

/// The stashes put aside while editing a commit, oldest first (see [`PUT_ASIDE`]). Read
/// before a rebase command, as it goes with the rebase when it's over.
pub(in crate::actions) fn put_aside_ids(repo: &gix::Repository) -> Vec<String> {
    std::fs::read_to_string(repo.git_dir().join(PUT_ASIDE))
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_owned)
        .collect()
}

/// After a rebase command: once the rebase is over, put back the stashes `ids` put aside
/// while editing a commit, oldest first. Whether they all went back (those that clash stay
/// in the stash list), or nothing while it's still going or there's nothing to put back.
pub(in crate::actions) fn put_back_when_done(
    repo: &gix::Repository,
    git: &Git,
    ids: &[String],
) -> Option<bool> {
    if ids.is_empty() || rebasing(repo) {
        return None;
    }
    let mut all = true;
    for id in ids {
        all &= pop_by_id(git, id).is_ok();
    }
    Some(all)
}

/// Put back the stash with this id (wherever it is in the list), staged changes staged again
/// when possible, and remove it.
pub(super) fn pop_by_id(git: &Git, id: &str) -> Result<()> {
    let list = git.run(&["stash", "list", "--format=%H"])?;
    let index = list
        .lines()
        .position(|line| line.trim() == id)
        .ok_or_else(|| said!("failed.theChangesPutAsideArentInThe"))?;
    let stash = format!("stash@{{{index}}}");
    match git.run(&["stash", "pop", "--quiet", "--index", &stash]) {
        Err(error) if error.to_string().contains("--index") => {
            git.run(&["stash", "pop", "--quiet", &stash]).map(drop)
        }
        result => result.map(drop),
    }
}
