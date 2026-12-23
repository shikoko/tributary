//! Deleting several branches at once, here and on a remote, and putting them back (see
//! `branches`).

use gix::ObjectId;

use crate::actions::BranchTip;
use crate::actions::backups::{BackupEvent, back_up};
use crate::actions::support::ref_id;
use crate::actions::validate::{
    check_new_branch_name, commit_id, current_branch, known_remote, require_ref,
};
use crate::error::{Error, Result};
use crate::git::{Git, Progress};
use crate::said::{Said, SaidValue, said};

/// How many branches one push deletes or puts back: their names and commits, twice each, have
/// to fit on a command line (about 32,000 characters on Windows).
const AT_ONCE: usize = 40;

/// Delete several branches (pruning), here or on a remote, each only if it still points at
/// the commit given. The ones that can't be deleted are reported; the rest still go.
pub(in crate::actions) fn delete_branches(
    repo: &gix::Repository,
    git: &Git,
    branches: Vec<BranchTip>,
    on_progress: &dyn Fn(Progress),
) -> Result<Said> {
    let (remote, there, here) = by_place(repo, branches)?;
    let mut failed = Failed::default();

    // The remote's first: when it can't be reached, nothing is deleted, to try again whole.
    let mut deletions = Vec::new();
    for tip in &there {
        if !is_at(ref_id(repo, &tracking(&remote, tip)), tip) {
            failed.add(tip, changed_on(&remote));
            continue;
        }
        deletions.push(RefPush {
            tip,
            lease: tip.id.clone(),
            source: String::new(),
        });
    }
    let gone = push_each(git, &remote, &deletions, &mut failed, on_progress)?;
    for tip in &gone {
        if let Ok(id) = ObjectId::from_hex(tip.id.as_bytes()) {
            back_up(
                repo,
                git,
                &tracking(&remote, tip),
                BackupEvent::DeletedFromRemote,
                id,
            );
        }
    }

    let current = current_branch(repo).ok();
    let mut deleted = Vec::new();
    for tip in &here {
        let result = (|| {
            let full_name = format!("refs/heads/{}", tip.name);
            require_ref(repo, &full_name, &tip.name)?;
            if current.as_deref() == Some(tip.name.as_str()) {
                return Err(said!("failed.itsCheckedOut").into());
            }
            if !is_at(ref_id(repo, &full_name), tip) {
                return Err(said!("failed.itHasNewCommitsSince").into());
            }
            // The commits were checked against the branch chosen (which may be a remote
            // one, where `-d` only knows about the checked-out branch).
            git.run(&["branch", "-D", &tip.name])?;
            if let Ok(id) = ObjectId::from_hex(tip.id.as_bytes()) {
                back_up(repo, git, &full_name, BackupEvent::Deleted, id);
            }
            Ok::<(), Error>(())
        })();
        match result {
            Ok(()) => deleted.push(tip),
            Err(error) => failed.add(tip, reason(&error)),
        }
    }

    let done = match (deleted.as_slice(), gone.as_slice()) {
        ([], []) => {
            return Err(match failed.list() {
                Some(list) => said!("failed.couldntDeleteList", list).into(),
                None => "Choose a branch to delete.".into(),
            });
        }
        ([one], []) => said!("done.deletedBranchName", name = one.name.clone()),
        (many, []) => said!("done.deletedCountBranches", count = many.len()),
        ([], [one]) => said!(
            "done.deletedBranchFromRemote",
            branch = one.name.clone(),
            remote
        ),
        ([], many) => said!(
            "done.deletedCountBranchesFromRemote",
            count = many.len(),
            remote
        ),
        ([one], [other]) if one.name == other.name => said!(
            "done.deletedBranchHereAndFromRemote",
            branch = one.name.clone(),
            remote
        ),
        (here, there) => said!(
            "done.deletedBranchesHereAndFromRemote",
            here = said!("count.branch", count = here.len()),
            there = there.len(),
            remote
        ),
    };
    Ok(match failed.list() {
        None => done,
        Some(list) => said!("done.doneButCouldntDelete", done, list),
    })
}

/// Put back deleted branches, with the upstream they had, or on their remote (undoing a prune).
pub(in crate::actions) fn restore_branches(
    repo: &gix::Repository,
    git: &Git,
    branches: Vec<BranchTip>,
    on_progress: &dyn Fn(Progress),
) -> Result<Said> {
    let (remote, there, here) = by_place(repo, branches)?;
    let mut failed = Failed::default();

    // The remote's first, as when deleting them: when it can't be reached, it can be undone
    // again, whole.
    let mut pushes = Vec::new();
    for tip in &there {
        match ref_id(repo, &tracking(&remote, tip)) {
            // Already there, as it was (it was never deleted): nothing to do.
            now if is_at(now, tip) => {}
            Some(_) => failed.add(tip, exists_again_on(&remote)),
            None => match commit_id(repo, &tip.id) {
                Ok(id) => pushes.push(RefPush {
                    tip,
                    lease: String::new(),
                    source: id.to_string(),
                }),
                Err(error) => failed.add(tip, reason(&error)),
            },
        }
    }
    let pushed = push_each(git, &remote, &pushes, &mut failed, on_progress)?;

    let mut restored = Vec::new();
    for tip in &here {
        // Already there, as it was: nothing to do.
        if is_at(ref_id(repo, &format!("refs/heads/{}", tip.name)), tip) {
            continue;
        }
        let result = (|| {
            check_new_branch_name(repo, git, &tip.name)?;
            let id = commit_id(repo, &tip.id)?;
            git.run(&["branch", &tip.name, &id.to_string()])?;
            if let (Some(remote), Some(merge)) = (&tip.remote, &tip.merge)
                && !remote.starts_with('-')
                && merge.starts_with("refs/")
            {
                git.run(&["config", &format!("branch.{}.remote", tip.name), remote])?;
                git.run(&["config", &format!("branch.{}.merge", tip.name), merge])?;
            }
            Ok::<(), Error>(())
        })();
        match result {
            Ok(()) => restored.push(tip),
            Err(error) => failed.add(tip, reason(&error)),
        }
    }

    let done = match (restored.as_slice(), pushed.as_slice()) {
        ([], []) => {
            return match failed.list() {
                None => Ok(said!("done.nothingToRestoreTheBranchesAreThere")),
                Some(list) => Err(said!("failed.couldntRestoreList", list).into()),
            };
        }
        ([one], []) => said!("done.restoredBranchName", name = one.name.clone()),
        (many, []) => said!("done.restoredCountBranches", count = many.len()),
        ([], [one]) => said!(
            "done.pushedBranchBackToRemote",
            branch = one.name.clone(),
            remote
        ),
        ([], many) => said!(
            "done.pushedCountBranchesBackToRemote",
            count = many.len(),
            remote
        ),
        ([one], [other]) if one.name == other.name => said!(
            "done.restoredBranchHereAndOnRemote",
            branch = one.name.clone(),
            remote
        ),
        (here, there) => said!(
            "done.restoredBranchesHereAndOnRemote",
            here = said!("count.branch", count = here.len()),
            there = there.len(),
            remote
        ),
    };
    Ok(match failed.list() {
        None => done,
        Some(list) => said!("done.doneButCouldntRestore", done, list),
    })
}

/// The remote (empty when none is on one), and the branches there and here.
fn by_place(
    repo: &gix::Repository,
    branches: Vec<BranchTip>,
) -> Result<(String, Vec<BranchTip>, Vec<BranchTip>)> {
    let (there, here): (Vec<_>, Vec<_>) = branches
        .into_iter()
        .partition(|branch| branch.on_remote.is_some());
    let mut remotes: Vec<&str> = there
        .iter()
        .filter_map(|tip| tip.on_remote.as_deref())
        .collect();
    remotes.dedup();
    let remote = match remotes.as_slice() {
        [] => String::new(),
        [one] => known_remote(repo, one)?,
        _ => return Err("Branches can only be changed on one remote at a time.".into()),
    };
    Ok((remote, there, here))
}

/// What the remote's branch is remembered as here.
fn tracking(remote: &str, tip: &BranchTip) -> String {
    format!("refs/remotes/{remote}/{}", tip.name)
}

/// Whether a branch, now at `now`, is still where it was listed.
fn is_at(now: Option<ObjectId>, tip: &BranchTip) -> bool {
    now.is_some() && now == ObjectId::from_hex(tip.id.as_bytes()).ok()
}

/// The branches that couldn't be changed, and why.
#[derive(Default)]
struct Failed(Vec<Said>);

impl Failed {
    fn add(&mut self, tip: &BranchTip, reason: impl Into<SaidValue>) {
        let name = match &tip.on_remote {
            Some(remote) => format!("{remote}/{}", tip.name),
            None => tip.name.clone(),
        };
        self.0.push(
            Said::new("failed.nameWithReason")
                .with("name", name)
                .with("reason", reason),
        );
    }

    /// "feat/a (it has new commits since), feat/b (it's checked out)", if there are any.
    fn list(&self) -> Option<Said> {
        self.0
            .iter()
            .cloned()
            .rev()
            .reduce(|rest, first| said!("failed.firstThenRest", first, rest))
    }
}

fn changed_on(remote: &str) -> Said {
    said!("failed.itHasChangedOnRemoteSince", remote)
}

fn exists_again_on(remote: &str) -> Said {
    said!("failed.itExistsAgainOnRemote", remote)
}

/// An error, as the reason beside a branch's name.
fn reason(error: &Error) -> SaidValue {
    match error {
        Error::Said(said) => said.clone().into(),
        other => other.to_string().trim().to_owned().into(),
    }
}

/// One branch of a push: made on the remote from `source`, or deleted there without one, and
/// only while the remote has it at `lease` (empty: while it hasn't got it).
struct RefPush<'a> {
    tip: &'a BranchTip,
    lease: String,
    source: String,
}

/// Push them all, resolving to the ones the remote took; the others go in `failed`. Fails when
/// none could be, as when it can't be reached.
fn push_each<'a>(
    git: &Git,
    remote: &str,
    pushes: &[RefPush<'a>],
    failed: &mut Failed,
    on_progress: &dyn Fn(Progress),
) -> Result<Vec<&'a BranchTip>> {
    let mut taken = Vec::new();
    for batch in pushes.chunks(AT_ONCE) {
        let mut args = vec!["push".to_owned(), "--progress".to_owned()];
        args.extend(batch.iter().map(|push| {
            format!(
                "--force-with-lease=refs/heads/{}:{}",
                push.tip.name, push.lease
            )
        }));
        args.push(remote.to_owned());
        args.extend(
            batch
                .iter()
                .map(|push| format!("{}:refs/heads/{}", push.source, push.tip.name)),
        );
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        let refused = match git.run_progress(&args, on_progress) {
            Ok(_) => Vec::new(),
            Err(error) => {
                let refused = refusals(&error.to_string());
                if refused.is_empty() {
                    // Nothing in this push went. What did in the ones before it is kept.
                    if taken.is_empty() {
                        return Err(error);
                    }
                    for push in batch {
                        failed.add(push.tip, reason(&error));
                    }
                    break;
                }
                refused
            }
        };
        for push in batch {
            match refused.iter().find(|(name, _)| *name == push.tip.name) {
                None => taken.push(push.tip),
                Some((_, why)) if why == "stale info" && push.source.is_empty() => {
                    failed.add(push.tip, changed_on(remote));
                }
                Some((_, why)) if why == "stale info" => {
                    failed.add(push.tip, exists_again_on(remote));
                }
                Some((_, why)) => failed.add(push.tip, why.clone()),
            }
        }
    }
    Ok(taken)
}

/// The branches a push says were refused, and why:
/// ` ! [remote rejected] feat/x (protected branch hook declined)`, or with what was pushed
/// there, ` ! [rejected] 3f2a1bc -> feat/x (stale info)`.
fn refusals(output: &str) -> Vec<(String, String)> {
    output
        .lines()
        .filter_map(|line| {
            let (_, rest) = line.trim().strip_prefix("! [")?.split_once(']')?;
            let (names, why) = rest.trim().split_once(" (")?;
            let name = names.rsplit(" -> ").next()?.trim();
            Some((
                name.to_owned(),
                why.strip_suffix(')').unwrap_or(why).to_owned(),
            ))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_a_push_refused() {
        let output = "remote: error: GH006: Protected branch update failed for refs/heads/feat/x.\n\
            To github.com:acme-studio/notebook.git\n \
            - [deleted]         feat/gone\n \
            ! [remote rejected] feat/x (protected branch hook declined)\n \
            ! [rejected]        feat/y (stale info)\n \
            ! [rejected]        3f2a1bc4 -> feat/z (stale info)\n\
            error: failed to push some refs to 'github.com:acme-studio/notebook.git'";
        let found = refusals(output);
        let found: Vec<(&str, &str)> = found
            .iter()
            .map(|(name, why)| (name.as_str(), why.as_str()))
            .collect();
        assert_eq!(
            found,
            [
                ("feat/x", "protected branch hook declined"),
                ("feat/y", "stale info"),
                ("feat/z", "stale info"),
            ]
        );
        assert!(refusals("fatal: Could not read from remote repository.").is_empty());
    }
}
