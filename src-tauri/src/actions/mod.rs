//! Actions that change a repository. They run the user's own `git`, so they behave
//! exactly like git does on the command line (line endings, LFS, hooks, credentials, …).
//!
//! Every value that ends up on git's command line is checked first (commit ids must
//! be full ids of existing commits, branch and remote names must exist or be valid),
//! so nothing can be mistaken for a git option.

mod action;
mod arguments;
mod backups;
mod bisect;
mod blame;
mod branches;
mod changes;
mod clone;
mod conflict_lines;
mod conflict_sides;
mod conflicts;
mod describe;
mod diff;
mod diff_tools;
mod elsewhere;
mod file_names;
mod file_sizes;
mod files;
mod goto;
mod history;
mod hooks;
mod identity;
mod ignored;
mod lfs;
mod lfs_count;
mod lfs_health;
mod lfs_prefetch;
mod lfs_settings;
mod local_history;
mod merge_check;
mod move_branch;
mod partial;
mod patches;
mod perform;
mod prune;
mod push_branches;
mod rebased;
mod releases;
mod remembered;
mod remote;
mod remote_settings;
mod rewrites;
mod search;
mod setup_check;
mod shelves;
mod signing;
mod size;
mod snapshot;
mod sparse;
mod speed;
mod split;
pub mod ssh;
mod stacks;
mod stash;
mod submodules;
mod support;
mod tags;
mod team;
mod team_work;
mod unity;
mod unity_meta;
mod update;
mod validate;
mod worktrees;

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use crate::error::{Error, Result};
use crate::git::Progress;
use crate::said::Said;

pub use action::Action;
pub use arguments::{BranchTip, LockRef, MergeMode, RebaseStep, Side, StepAction};
pub use backups::{BACKUP_DAYS, Backup, BackupEvent, backups};
pub use bisect::Verdict;
pub use blame::{Blame, BlameCommit, BlameLine, blame};
pub use branches::{RemoteBranchChoice, UpstreamChoices, upstream_choices};
pub use changes::pushed_to;
pub use clone::{CloneOptions, clone_repository, init_repository};
pub use conflict_sides::{ConflictSides, OneConflictSides, SideCommit, conflict_sides};
pub use conflicts::{ConflictText, WholeBecause, conflict_text};
pub use describe::{ActionInfo, Rewrite, Running};
pub use diff::{
    ConflictVersion, DiffLine, DiffSource, FileDiff, Hunk, LineKind, Media, MediaKind,
    SubmoduleChange, SubmoduleCommit, file_diff,
};
pub use diff_tools::{DiffToolSettings, Scope, ToolChoice, diff_tool_settings, set_diff_tool};
pub use elsewhere::{OtherChange, Overlap, changed_elsewhere};
pub use file_names::{LONG_PATH, NameProblem, Problem};
pub use file_sizes::{FileSize, file_sizes};
pub use files::{FileHistory, file_history};
pub use goto::find_commit;
pub use identity::{CommitTemplate, IdentitySetup, RepoIdentity, commit_template, repo_identity};
pub use ignored::{IgnoreReason, IgnoreRule, ignore_reason};
pub use lfs::{FileChecks, LargeFile, LfsStorage, file_checks, lfs_storage_of};
pub use lfs_health::{LfsHealth, lfs_health};
pub use lfs_prefetch::prefetch_lfs;
pub use lfs_settings::{LfsFolder, LfsSettings, LfsSuggestion, lfs_settings};
pub use local_history::{Snapshot, SnapshotFile, local_history, take_snapshot};
pub use merge_check::{MergeCheck, MergeOutcome, merge_check};
pub use move_branch::{BranchMove, MovePush, branch_move};
pub use partial::LineMode;
pub use patches::{PatchCommit, PatchFile, PatchInfo, patch_info, patch_text};
pub use prune::{
    BranchCopy, CommitBrief, LostCommits, PruneCandidate, PruneInfo, lost_commits, merged_counts,
    prune_candidates,
};
pub use push_branches::{BranchToPush, BranchesToPush, PushReason, branches_to_push};
pub use rebased::{RebasedCommit, RebasedUpstream, rebased_upstream};
pub use releases::{ReleaseItem, ReleaseNotes, release_notes};
pub use remembered::{
    MoveCheck, RememberedBranch, RememberedChoice, move_check, set_aside_branches,
};
pub use remote::{UnseenCommit, UnseenCommits, unseen_commits};
pub use remote_settings::{RemoteInfo, remotes};
pub use rewrites::{BranchVersion, CommitPair, PairStatus, RangeDiff, branch_versions, range_diff};
pub use search::{
    AuthorMatch, FileMatch, FoundCommit, Mentions, SearchMode, SearchOverview, SearchResult,
    id_list, mentions, search_commits, search_overview,
};
pub use setup_check::{CheckStatus, Engine, ProjectSetup, SetupCheck, SetupFix, project_setup};
pub use shelves::{Shelf, ShelfFile, shelves};
pub use signing::{SigningKey, SigningMode, SigningSettings, signing_keys, signing_settings};
pub use size::{BigFile, RepoSize, SizeGroup, repo_size};
pub use sparse::{FolderChoice, SparseSettings, sparse_settings};
pub use speed::{SpeedSettings, SpeedUp, speed_settings};
pub use ssh::{SshCheck, SshKey, check_ssh_key, generate_ssh_key, ssh_keys};
pub use stacks::{Stacked, branch_stacks};
pub use submodules::{Submodule, SubmoduleState, submodules};
pub use tags::{TagToPush, TagsToPush, tags_to_push};
pub use team::{
    BranchActivity, BranchPerson, TeamActivity, TeamPerson, TeamPulse, team_activity, team_pulse,
};
pub use team_work::{FileKind, Hotspot, KindCount, PersonWork, TeamWork, WorkCommit, team_work};
pub use unity::{UnitySetup, unity_setup};
pub use unity_meta::{MetaKind, MetaProblem};

use self::perform::perform;
use self::validate::current_branch;

/// What an action did.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    /// A short message for the user.
    pub message: String,
    /// After pushing a new branch: the page the remote suggested for opening a pull request.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pull_request: Option<String>,
    /// Where what the action threw away was kept, to undo it (like discarded changes).
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backup: Option<String>,
    /// After a push: the files the pushed commits changed.
    #[ts(as = "Option<_>", optional)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub pushed_files: Vec<String>,
    /// What undoes it, when something does.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub undo: Option<Action>,
    /// The commit it made in place of the one it was about (with a new message), to show.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commit: Option<String>,
    /// The message as a phrase of the interface's, for it to show in its language.
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub said: Option<Said>,
}

/// What an action reports besides its message.
#[derive(Default)]
struct Extra {
    pull_request: Option<String>,
    backup: Option<String>,
    pushed_files: Vec<String>,
    commit: Option<String>,
    said: Option<Said>,
}

impl Extra {
    /// Keep `said` for the interface to show in its language, and give back its English.
    fn say(&mut self, said: Said) -> String {
        let english = said.english();
        self.said = Some(said);
        english
    }
}

/// Run `action` and return a short message saying what happened.
pub fn run(path: &Path, action: Action) -> Result<String, Error> {
    run_with_progress(path, action, &|_| {}).map(|outcome| outcome.message)
}

/// Like [`run`], reporting how far a fetch, pull or push has got.
pub fn run_with_progress(
    path: &Path,
    action: Action,
    on_progress: &dyn Fn(Progress),
) -> Result<Outcome, Error> {
    // git may ask for a password more than once in it: it's asked for once.
    let _asking = crate::git::askpass::OneAction::start();
    let before = where_head_is(path);
    let done = action.clone();
    let mut extra = Extra::default();
    let message = perform(path, action, on_progress, &mut extra)?;
    let undo = describe::undo(&done, &before, extra.backup.as_deref());
    // Only the action's own message: a phrase kept by an action it ran on the way (a
    // sync's pull) doesn't stand for the message it ended with.
    let said = extra.said.filter(|said| said.english() == message);
    Ok(Outcome {
        message,
        pull_request: extra.pull_request,
        backup: extra.backup,
        pushed_files: extra.pushed_files,
        undo,
        commit: extra.commit,
        said,
    })
}

/// Where HEAD is, before an action: its branch (none when detached), and its commit.
fn where_head_is(path: &Path) -> describe::Before {
    let Ok(repo) = crate::repo::discover(path) else {
        return describe::Before::default();
    };
    describe::Before {
        branch: current_branch(&repo).ok(),
        commit: repo.head_id().ok().map(|id| id.to_string()),
    }
}
