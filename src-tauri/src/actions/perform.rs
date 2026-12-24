//! Running an [`Action`]: each kind is handed to the module that does it.

use std::path::Path;

use crate::error::{Error, Result};
use crate::git::{Git, Progress};

use super::remote::Force;
use super::stash::{pop_stash, stash_top};
use super::{
    Action, Extra, backups, bisect, branches, changes, conflicts, diff, history, identity, ignored,
    lfs, lfs_count, lfs_health, lfs_settings, local_history, move_branch, partial, patches,
    push_branches, rebased, remembered, remote, remote_settings, setup_check, shelves, signing,
    size, sparse, speed, split, stacks, stash, submodules, tags, unity, update, worktrees,
};

pub(super) fn perform(
    path: &Path,
    action: Action,
    on_progress: &dyn Fn(Progress),
    extra: &mut Extra,
) -> Result<String, Error> {
    let repo = crate::repo::discover(path).map_err(|e| Error::not_a_repository(path, e))?;
    let workdir = repo
        .workdir()
        .ok_or("This repository has no working tree, so this can't be done here.")?
        .to_owned();
    let git = Git::find(workdir)?;

    match action {
        Action::ResetHard { id } => {
            branches::reset_hard(&repo, &git, id).map(|said| extra.say(said))
        }
        Action::CheckoutBranch { name } => {
            branches::checkout_branch(&repo, &git, name, on_progress).map(|said| extra.say(said))
        }
        Action::CheckoutRemoteBranch { name } => {
            branches::checkout_remote_branch(&repo, &git, name, on_progress)
        }
        Action::TakeUpstream {
            branch,
            from,
            to,
            keep,
            checkout,
        } => rebased::take_upstream(
            &repo,
            &git,
            branch,
            from,
            to,
            keep,
            checkout,
            on_progress,
            extra,
        ),
        Action::MoveBranch { branch, from, to } => {
            rebased::move_branch(&repo, &git, branch, from, to, on_progress)
        }
        Action::MoveBranchTo {
            branch,
            from,
            to,
            push,
        } => move_branch::move_branch_to(&repo, &git, branch, from, to, push, on_progress),
        Action::CheckoutCommit { id } => branches::checkout_commit(&repo, &git, id, on_progress),
        Action::CreateBranch { name, id, checkout } => {
            branches::create_branch(&repo, &git, name, id, checkout, on_progress)
                .map(|said| extra.say(said))
        }
        Action::Fetch {
            background,
            update_others,
        } => remote::fetch(&repo, &git, background, update_others, on_progress),
        Action::Pull => remote::pull(&repo, &git, on_progress).map(|said| extra.say(said)),
        Action::FetchLatest { update_others } => {
            remote::fetch_latest(&repo, &git, update_others, on_progress, extra)
        }
        Action::UpdateBranch { branch, from, tip } => {
            update::update_branch(&repo, &git, branch, from, tip, extra)
        }
        Action::FetchRequest {
            remote,
            number,
            forge,
            base,
            branch,
        } => remote::fetch_request(
            &repo,
            &git,
            remote::RequestToFetch {
                remote,
                number,
                forge,
                base,
                branch,
            },
            on_progress,
        ),
        Action::Sync => remote::sync(&repo, &git, on_progress, extra).map(|said| extra.say(said)),
        Action::Push {
            force,
            no_verify,
            overwrite,
        } => {
            let force = match (force, overwrite) {
                (false, _) => Force::No,
                (true, false) => Force::Safe,
                (true, true) => Force::Overwrite,
            };
            remote::push(&repo, &git, force, no_verify, on_progress, extra)
                .map(|said| extra.say(said))
        }
        Action::PushTo {
            branch,
            remote: to,
            no_verify,
        } => remote::push_to(&repo, &git, branch, to, no_verify, on_progress, extra)
            .map(|said| extra.say(said)),
        Action::SetPushRemote { branch, remote: to } => {
            remote::set_push_remote(&repo, &git, branch, to).map(|said| extra.say(said))
        }
        Action::Shelve {
            paths,
            description,
            keep,
        } => shelves::shelve(&repo, &git, paths, description, keep, on_progress, extra),
        Action::RestoreFromHistory { reference, paths } => {
            local_history::restore_from_history(&repo, &git, reference, paths, extra)
        }
        Action::OpenShelf { reference } => shelves::open_shelf(&repo, &git, reference, on_progress),
        Action::DeleteShelf { reference } => shelves::delete_shelf(&git, reference),
        Action::AnyDiskSpace { action } => {
            lfs_count::without_space_check(|| perform(path, *action, on_progress, extra))
        }
        Action::StashAndRetry {
            action,
            include_untracked,
        } => {
            if matches!(*action, Action::StashAndRetry { .. }) {
                return Err("Nested retries aren't supported.".into());
            }
            let before = stash_top(&git);
            let mut args = vec![
                "stash",
                "push",
                "--quiet",
                "--message",
                "Tributary: stashed to retry",
            ];
            if include_untracked {
                args.push("--include-untracked");
            }
            git.run(&args)?;
            if stash_top(&git) == before {
                // Nothing was stashed after all.
                return perform(path, *action, on_progress, extra);
            }
            match perform(path, *action, on_progress, extra) {
                Err(error) => match pop_stash(&git) {
                    Ok(()) => Err(error),
                    Err(_) => Err(format!(
                        "{error}\n\nYour changes couldn't be put back automatically. They're saved as stash@{{0}}."
                    ).into()),
                },
                Ok(message) => match pop_stash(&git) {
                    Ok(()) => Ok(format!("{message}, and put your changes back")),
                    Err(conflict) => Err(format!(
                        "{message}, but your changes conflict with it. Resolve the conflicts in the marked files; \
                         your changes are also still saved as stash@{{0}}.\n\n{conflict}"
                    ).into()),
                },
            }
        }
        Action::StashPush {
            message,
            include_untracked,
            paths,
        } => stash::stash_push(&git, message, include_untracked, paths),
        Action::StashApply { index, id } => {
            stash::stash_apply(&git, index, id).map(|said| extra.say(said))
        }
        Action::StashPop { index, id } => {
            stash::stash_pop(&git, index, id).map(|said| extra.say(said))
        }
        Action::StashDrop { index, id } => {
            stash::stash_drop(&git, index, id).map(|said| extra.say(said))
        }
        Action::Stage { paths } => changes::stage(&git, paths).map(|said| extra.say(said)),
        Action::StageIgnored { paths } => ignored::stage_ignored(&git, paths),
        Action::Unstage { paths } => {
            changes::unstage(&repo, &git, paths).map(|said| extra.say(said))
        }
        Action::StageAll => changes::stage_all(&repo, &git).map(|said| extra.say(said)),
        Action::UnstageAll => changes::unstage_all(&repo, &git).map(|said| extra.say(said)),
        Action::Commit {
            message,
            amend,
            no_verify,
        } => changes::commit(&repo, &git, message, amend, no_verify).map(|said| extra.say(said)),
        Action::ResetSoft { id } => branches::reset_soft(&repo, &git, id),
        Action::DeleteBranch { name, force } => {
            branches::delete_branch(&repo, &git, name, force).map(|said| extra.say(said))
        }
        Action::DeleteRemoteBranch { name } => {
            branches::delete_remote_branch(&repo, &git, name).map(|said| extra.say(said))
        }
        Action::DeleteBranches { branches } => {
            branches::delete_branches(&repo, &git, branches, on_progress)
                .map(|said| extra.say(said))
        }
        Action::RestoreBranches { branches } => {
            branches::restore_branches(&repo, &git, branches, on_progress)
                .map(|said| extra.say(said))
        }
        Action::RestoreRemoteBranch { name, id } => {
            branches::restore_remote_branch(&repo, &git, name, id, on_progress)
                .map(|said| extra.say(said))
        }
        Action::RestoreBackup { reference } => {
            backups::restore_backup(&repo, &git, reference, on_progress)
        }
        Action::RemoveBackup { reference } => backups::remove_backup(&git, reference),
        Action::RenameBranch { name, new_name } => {
            branches::rename_branch(&repo, &git, name, new_name).map(|said| extra.say(said))
        }
        Action::SetUpstream {
            branch,
            upstream,
            rename_to,
        } => branches::set_upstream(&repo, &git, branch, upstream, rename_to),
        Action::Merge { target, mode } => {
            history::merge(&repo, &git, target, mode).map(|said| extra.say(said))
        }
        Action::Rebase { onto } => history::rebase(&repo, &git, onto),
        Action::CherryPick { id } => {
            history::cherry_pick(&repo, &git, id).map(|said| extra.say(said))
        }
        Action::CherryPickOnto { id, branch } => {
            history::cherry_pick_onto(&repo, &git, id, branch, extra).map(|said| extra.say(said))
        }
        Action::DropTip { branch, id } => {
            history::drop_tip(&repo, &git, branch, id).map(|said| extra.say(said))
        }
        Action::Revert { id } => history::revert(&repo, &git, id).map(|said| extra.say(said)),
        Action::ContinueOperation => conflicts::continue_operation(&repo, &git),
        Action::SkipCommit => conflicts::skip_commit(&repo, &git),
        Action::AbortOperation => conflicts::abort_operation(&repo, &git),
        Action::CherryPickMany { ids } => {
            history::cherry_pick_many(&repo, &git, ids).map(|said| extra.say(said))
        }
        Action::RevertMany { ids } => {
            history::revert_many(&repo, &git, ids).map(|said| extra.say(said))
        }
        Action::InteractiveRebase { onto, steps } => {
            history::interactive_rebase(&repo, &git, onto, steps)
        }
        Action::FixupInto { id } => history::fixup_into(&repo, &git, id),
        Action::EditMessage { id, message } => {
            history::edit_message(&repo, &git, id, message, extra)
        }
        Action::SquashCommits { ids, message } => {
            history::squash_commits(&repo, &git, ids, message, extra)
        }
        Action::EditContents { id } => history::edit_contents(&repo, &git, id),
        Action::SaveEditedCommit {
            message,
            no_verify,
            branch,
            tip,
        } => history::save_edited_commit(&repo, &git, message, no_verify, branch, tip, extra),
        Action::SplitCommit {
            id,
            paths,
            first,
            second,
        } => split::split_commit(&repo, &git, id, paths, first, second),
        Action::Restack { onto, old } => stacks::restack(&repo, &git, onto, old),
        Action::MigrateToLfs {
            patterns,
            everything,
        } => size::migrate_to_lfs(&repo, &git, patterns, everything),
        Action::CreateTag { name, id, message } => {
            tags::create_tag(&repo, &git, name, id, message).map(|said| extra.say(said))
        }
        Action::DeleteTag { name } => {
            tags::delete_tag(&repo, &git, name).map(|said| extra.say(said))
        }
        Action::RestoreTag { name, id } => {
            tags::restore_tag(&repo, &git, name, id).map(|said| extra.say(said))
        }
        Action::PushTag { name, remote } => {
            tags::push_tag(&repo, &git, name, remote, on_progress).map(|said| extra.say(said))
        }
        Action::PushTags { names, remote } => {
            tags::push_tags(&repo, &git, names, remote, on_progress)
        }
        Action::PushBranches {
            names,
            remote,
            remembered,
        } => push_branches::push_branches(&repo, &git, names, remote, remembered, on_progress),
        Action::DeleteRemoteTag { name, remote } => {
            tags::delete_remote_tag(&repo, &git, name, remote).map(|said| extra.say(said))
        }
        Action::ResolveConflicts { paths, keep } => {
            conflicts::resolve_conflicts(&repo, &git, paths, keep)
        }
        Action::RecreateConflicts { paths } => conflicts::recreate_conflicts(&repo, &git, paths),
        Action::ResolveWithText { file, text } => conflicts::resolve_with_text(&git, file, text),
        Action::LockFiles { paths } => lfs::lock_files(&git, paths),
        Action::TrackWithLfs { patterns, paths } => lfs::track_with_lfs(&git, patterns, paths),
        Action::DiscardFiles { paths } => changes::discard_files(&repo, &git, paths, extra),
        Action::DiscardAll => changes::discard_all(&repo, &git, extra).map(|said| extra.say(said)),
        Action::RestoreDiscarded { reference } => {
            if partial::is_discarded_lines(&git, &reference) {
                partial::restore_discarded_lines(&repo, &git, &reference)
            } else {
                changes::restore_discarded(&repo, &git, reference).map(|said| extra.say(said))
            }
        }
        Action::ApplyLines {
            file,
            mode,
            added,
            removed,
        } => partial::apply_lines(&repo, &git, file, mode, added, removed, extra),
        Action::IgnorePaths { patterns } => changes::ignore_paths(&git, patterns),
        Action::UnignorePaths { patterns } => changes::unignore_paths(&git, patterns),
        Action::PruneLfs => lfs::prune_lfs(&git),
        Action::DownloadLfsFiles => lfs_health::download_lfs_files(&git, on_progress),
        Action::SetLfsFetchFolders { include, exclude } => {
            lfs_settings::set_lfs_fetch_folders(&git, include, exclude)
        }
        Action::SetUpLfs => lfs_health::set_up_lfs(&git, on_progress),
        Action::AddWorktree {
            path,
            branch,
            create,
            start,
        } => worktrees::add_worktree(&repo, &git, path, branch, create, start),
        Action::RemoveWorktree { path, force } => {
            worktrees::remove_worktree(&repo, &git, path, force)
        }
        Action::PruneWorktrees => worktrees::prune_worktrees(&git),
        Action::OpenInDiffTool { source, path } => {
            diff::open_in_diff_tool(&repo, &git, source, path)
        }
        Action::OpenInMergeTool { path } => diff::open_in_merge_tool(&git, path),
        Action::SetIdentity { name, email } => identity::set_identity(&git, name, email),
        Action::UseIdentity { identity } => identity::use_identity(&git, path, identity),
        Action::SetCommitTemplate { text } => identity::set_commit_template(&git, text),
        Action::FixSetup { fix } => {
            let top = repo.workdir().map(Path::to_owned).unwrap_or_default();
            setup_check::fix_setup(&git, &top, fix)
        }
        Action::SetSigning { mode, key } => signing::set_signing(&git, mode, key),
        Action::SavePatch { ids, file } => patches::save_patch(path, ids, file),
        Action::ApplyPatch { file, as_commits } => patches::apply_patch(&git, file, as_commits),
        Action::SetSpeedUp { which, on } => speed::set_speed_up(&git, which, on, on_progress),
        Action::SpeedUpAll => speed::speed_up_all(&git, path, on_progress),
        Action::SetSparseFolders { folders } => {
            sparse::set_sparse_folders(&git, folders, on_progress)
        }
        Action::SetUpUnityMerge { tool } => unity::set_up_unity_merge(&git, tool),
        Action::RemoveUnityMerge => unity::remove_unity_merge(&git),
        Action::UnitySmartMerge { file, tool } => unity::unity_smart_merge(&git, file, tool),
        Action::BisectStart { bad, good } => bisect::start(&repo, &git, bad, good),
        Action::BisectMark { verdict, id } => bisect::mark(&repo, &git, verdict, id),
        Action::BisectReset => bisect::reset(&repo, &git),
        Action::AddRemote { name, url } => remote_settings::add_remote(&git, name, url),
        Action::RenameRemote { from, to } => remote_settings::rename_remote(&git, from, to),
        Action::RemoveRemote { name } => remote_settings::remove_remote(&git, name),
        Action::SetRemoteUrl { name, url, push } => {
            remote_settings::set_remote_url(&git, name, url, push)
        }
        Action::MoveRemote {
            name,
            url,
            then,
            branches,
            local,
        } => remembered::move_remote(
            &repo,
            &git,
            remembered::Move {
                remote: name,
                url,
                then,
                branches,
                local,
            },
            on_progress,
        ),
        Action::KeepRemembered { references } => remembered::keep_remembered(&git, references),
        Action::ForgetRemembered { references } => {
            remembered::forget_remembered(&repo, &git, references)
        }
        Action::UntrackWithLfs { patterns } => lfs_settings::untrack_with_lfs(&git, patterns),
        Action::UpdateSubmodules { paths } => {
            submodules::update_submodules(&git, paths, on_progress)
        }
        Action::UnlockFiles { locks, force } => lfs::unlock_files(&git, locks, force),
    }
}
