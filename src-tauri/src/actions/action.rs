//! [`Action`]: everything the frontend can ask the actions to do, with what each one needs.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::github::Forge;

use super::{
    BranchTip, DiffSource, IdentitySetup, LineMode, LockRef, MergeMode, RebaseStep,
    RememberedChoice, SetupFix, Side, SigningMode, SpeedUp, Verdict,
};

/// Something to do to the repository, as sent by the frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    /// `git reset --hard <id>` on the checked-out branch.
    ResetHard { id: String },
    /// Switch to a local branch.
    CheckoutBranch { name: String },
    /// Create a local branch tracking a remote branch like `origin/feature`, and switch to it.
    CheckoutRemoteBranch { name: String },
    /// Take the version of `branch` its remote branch has, rebased elsewhere: move it from
    /// `from` to `to`, with `keep` (its commits that version hasn't got, oldest first) on top,
    /// and check it out when `checkout`. Its own version is kept in Restore.
    TakeUpstream {
        branch: String,
        from: String,
        to: String,
        keep: Vec<String>,
        checkout: bool,
    },
    /// Move `branch` from `from` back to `to`, which undoes [`Action::TakeUpstream`].
    MoveBranch {
        branch: String,
        from: String,
        to: String,
    },
    /// Move `branch`, which isn't checked out, from `from` to commit `to`, like
    /// `git branch --force`. With `push`, its remote branch is moved there too: a force push
    /// (with a lease) when that leaves commits behind on the remote.
    MoveBranchTo {
        branch: String,
        from: String,
        to: String,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        push: bool,
    },
    /// Check out a commit without a branch (detached HEAD).
    CheckoutCommit { id: String },
    /// Create a branch at a commit, and optionally switch to it.
    CreateBranch {
        name: String,
        id: String,
        checkout: bool,
    },
    /// Fetch from every remote. `background` fetches never show sign-in prompts. With
    /// `update_others`, local branches that aren't checked out and only lag behind their
    /// remote branches are brought up to them afterwards (see [`Action::UpdateBranch`]).
    Fetch {
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        background: bool,
        #[ts(as = "Option<_>", optional)]
        #[serde(default, rename = "updateOthers")]
        update_others: bool,
    },
    /// Pull into the checked-out branch.
    Pull,
    /// Fetch, and fast-forward the checked-out branch when nothing's in the way (never a merge).
    /// `update_others` as for [`Action::Fetch`].
    FetchLatest {
        #[ts(as = "Option<_>", optional)]
        #[serde(default, rename = "updateOthers")]
        update_others: bool,
    },
    /// Bring `branch`, a local branch that isn't checked out, up to `from`, a remote branch
    /// like `origin/main`, when it only lags behind it: it gets the new commits, and nothing
    /// else changes. `tip` is the commit it was on when this was asked for: if it has moved
    /// since, it's left as it is.
    UpdateBranch {
        branch: String,
        from: String,
        tip: String,
    },
    /// Fetch a pull (or merge) request's own commits from `remote`, the remote it's on,
    /// with `base`, the branch it goes into: from a fork too, whose branch isn't there.
    /// `branch` is its own branch, fetched by name where the site keeps no ref for it
    /// (Bitbucket).
    FetchRequest {
        remote: String,
        number: u64,
        forge: Forge,
        base: String,
        #[ts(optional)]
        #[serde(default)]
        branch: Option<String>,
    },
    /// Pull, then push, the checked-out branch: for one with commits of its own and its
    /// remote branch's. Stops on conflicts, and before pulling into a rewritten branch.
    Sync,
    /// Push the checked-out branch, setting its upstream if it has none.
    /// `force` uses `--force-with-lease`; `no_verify` skips the pre-push hook. With
    /// `overwrite` too, a force push replaces commits someone else pushed since the last fetch.
    Push {
        force: bool,
        #[ts(as = "Option<_>", optional)]
        #[serde(default, rename = "noVerify")]
        no_verify: bool,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        overwrite: bool,
    },
    /// Push a local branch (checked out or not) to `remote`, once: the remote it usually
    /// goes to gets it as Push sends it, another one by its own name. One that tracks
    /// nothing yet starts tracking it there. `no_verify` skips the pre-push hook.
    PushTo {
        branch: String,
        remote: String,
        #[ts(as = "Option<_>", optional)]
        #[serde(default, rename = "noVerify")]
        no_verify: bool,
    },
    /// Have Push send `branch` to `remote` from now on, while it pulls from where it did.
    SetPushRemote { branch: String, remote: String },
    /// Shelve the working copy's versions of `paths` (every change, when empty) for the
    /// team, as `description`; unless `keep`, take them out of the working copy after.
    Shelve {
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        paths: Vec<String>,
        description: String,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        keep: bool,
    },
    /// Put files back as a local history snapshot had them (all its files, when empty).
    RestoreFromHistory {
        reference: String,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        paths: Vec<String>,
    },
    /// Take a shelf's files into the working copy.
    OpenShelf { reference: String },
    /// Delete a shelf, on the remote and here.
    DeleteShelf { reference: String },
    /// Run `action` without checking there's room on the disk for the Git LFS files it
    /// downloads (the person chose to go ahead anyway).
    AnyDiskSpace { action: Box<Action> },
    /// Stash uncommitted changes, run `action`, then put the changes back.
    StashAndRetry {
        action: Box<Action>,
        #[ts(as = "Option<_>", optional)]
        #[serde(default, rename = "includeUntracked")]
        include_untracked: bool,
    },
    /// `git stash push`.
    StashPush {
        #[ts(optional = nullable)]
        message: Option<String>,
        #[ts(as = "Option<_>", optional)]
        #[serde(default, rename = "includeUntracked")]
        include_untracked: bool,
        /// Only these files (all changes when empty).
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        paths: Vec<String>,
    },
    /// Apply `stash@{index}`, which must be the stash commit `id`, and keep it.
    StashApply { index: usize, id: String },
    /// Apply `stash@{index}` and remove it from the stash list.
    StashPop { index: usize, id: String },
    /// Remove `stash@{index}` without applying it.
    StashDrop { index: usize, id: String },
    /// Stage files (`git add`).
    Stage { paths: Vec<String> },
    /// Stage files even though they're ignored (`git add --force`).
    StageIgnored { paths: Vec<String> },
    /// Unstage files, keeping their changes in the working tree.
    Unstage { paths: Vec<String> },
    /// Stage every change, including new files, but not files with conflicts to fix.
    StageAll,
    /// Unstage everything. A merge under way stays, with the files that had conflicts.
    UnstageAll,
    /// Commit the staged changes, or amend the last commit. `no_verify` skips the
    /// pre-commit and commit-msg hooks.
    Commit {
        message: String,
        amend: bool,
        #[ts(as = "Option<_>", optional)]
        #[serde(default, rename = "noVerify")]
        no_verify: bool,
    },
    /// `git reset --soft <id>`: move the branch, keeping all changes staged.
    ResetSoft { id: String },
    /// Delete a local branch. Without `force`, git refuses if it isn't merged.
    DeleteBranch { name: String, force: bool },
    /// Delete a branch like `origin/feature` from its remote.
    DeleteRemoteBranch { name: String },
    /// Delete several branches (pruning), here or on a remote, each only if it still points at
    /// the commit given. The ones that can't be deleted are reported; the rest still go.
    DeleteBranches { branches: Vec<BranchTip> },
    /// Put back deleted branches, with the upstream they had, or on their remote (undo).
    RestoreBranches { branches: Vec<BranchTip> },
    /// Push a deleted remote branch like `origin/feature` back, at commit `id` (undo).
    RestoreRemoteBranch { name: String, id: String },
    /// Put back what a backup kept (see [`backups`]).
    RestoreBackup { reference: String },
    /// Forget a backup.
    RemoveBackup { reference: String },
    /// Rename a local branch.
    RenameBranch {
        name: String,
        #[serde(rename = "newName")]
        new_name: String,
    },
    /// Make a local branch pull from and push to `upstream`, a remote branch ("origin/main"),
    /// or to none; with `rename_to`, rename it too. For a branch whose remote branch is gone.
    SetUpstream {
        branch: String,
        #[ts(optional = nullable)]
        upstream: Option<String>,
        #[ts(optional = nullable)]
        #[serde(default, rename = "renameTo")]
        rename_to: Option<String>,
    },
    /// Merge a branch, tag or commit into the checked-out branch.
    Merge {
        target: String,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        mode: MergeMode,
    },
    /// Rebase the checked-out branch onto a branch, tag or commit.
    Rebase { onto: String },
    /// Apply the changes of a commit on top of the checked-out branch.
    CherryPick { id: String },
    /// Apply the changes of commit `id` on top of `branch`: the checked-out one as
    /// [`Action::CherryPick`] does, or another without checking it out (stopping, changing
    /// nothing, when that would conflict).
    CherryPickOnto { id: String, branch: String },
    /// Move `branch` back off its tip `id`, onto its parent, when it's still there: undoes
    /// [`Action::CherryPickOnto`] onto a branch that isn't checked out.
    DropTip { branch: String, id: String },
    /// Make a new commit that undoes a commit.
    Revert { id: String },
    /// Carry on with a merge, rebase, cherry-pick or revert after resolving conflicts.
    ContinueOperation,
    /// Leave out the commit a rebase, cherry-pick or revert stopped at.
    SkipCommit,
    /// Give up on a merge, rebase, cherry-pick or revert, going back to how things were.
    AbortOperation,
    /// Cherry-pick several commits, in the order given (oldest first).
    CherryPickMany { ids: Vec<String> },
    /// Revert several commits, in the order given (newest first).
    RevertMany { ids: Vec<String> },
    /// Rewrite the commits after `onto` on the checked-out branch: reorder, reword,
    /// squash, fix up or drop them. `steps` lists every one of those commits, oldest first.
    InteractiveRebase {
        onto: String,
        steps: Vec<RebaseStep>,
    },
    /// Fold the staged changes into an earlier commit of the checked-out branch: commit
    /// them as a fixup of it, then rebase the commits after it with the fixup squashed in.
    FixupInto { id: String },
    /// Give commit `id` of the checked-out branch a new message. The newest one is amended
    /// (what's staged stays out of it); for an older one, the commits after it are made again
    /// on top of it, with uncommitted changes put aside meanwhile.
    EditMessage { id: String, message: String },
    /// Make one commit, with `message`, of commits that follow one another on the
    /// checked-out branch (`ids`, oldest first): the oldest one with the others folded in,
    /// keeping its author and date. The commits after them are made again on top of it,
    /// with uncommitted changes put aside meanwhile.
    SquashCommits { ids: Vec<String>, message: String },
    /// Stop on commit `id` of the checked-out branch with its changes staged, to change
    /// what it holds; uncommitted changes are put aside meanwhile. Saved with
    /// [`Action::SaveEditedCommit`], or given up with [`Action::AbortOperation`].
    EditContents { id: String },
    /// Commit the staged changes as the commit being edited (its author and date kept),
    /// then make the commits after it again on top. `branch` and `tip` are where the edit
    /// started from (the operation's), to undo it with.
    SaveEditedCommit {
        message: String,
        #[ts(as = "Option<_>", optional)]
        #[serde(default, rename = "noVerify")]
        no_verify: bool,
        branch: String,
        tip: String,
    },
    /// Split a commit of the checked-out branch in two: `paths` (some of its files) move into
    /// a new commit right after it, with message `second`; it keeps the rest, with `first`.
    SplitCommit {
        id: String,
        paths: Vec<String>,
        first: String,
        second: String,
    },
    /// Move files matching `patterns` into Git LFS by rewriting history: the checked-out
    /// branch's commits not pushed yet, or with `everything`, every local branch's history.
    MigrateToLfs {
        patterns: Vec<String>,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        everything: bool,
    },
    /// Move the checked-out branch onto the new version of `onto`, which was rewritten after
    /// it was built on `old` (an earlier version of `onto`).
    Restack { onto: String, old: String },
    /// Create a tag on a commit: annotated when there is a message, lightweight otherwise.
    CreateTag {
        name: String,
        id: String,
        #[ts(optional = nullable)]
        message: Option<String>,
    },
    /// Delete a local tag.
    DeleteTag { name: String },
    /// Put back a deleted tag, pointing at a commit or tag object `id`.
    RestoreTag { name: String, id: String },
    /// Push a tag to a remote (the default remote when none is given).
    PushTag {
        name: String,
        #[ts(optional = nullable)]
        remote: Option<String>,
    },
    /// Push several tags to a remote, in one push.
    PushTags { names: Vec<String>, remote: String },
    /// Push several branches to a remote, in one push: each to its branch there, or one of
    /// its name, which it then tracks. And `remembered`: the remote's branches remembered
    /// from its last fetch that it no longer has, back to it as they were.
    PushBranches {
        names: Vec<String>,
        remote: String,
        #[serde(default)]
        remembered: Vec<String>,
    },
    /// Delete a tag from a remote.
    DeleteRemoteTag { name: String, remote: String },
    /// Resolve conflicted files by taking one side's version of each whole file: yours
    /// (the checked-out branch, or the branch being rebased) or theirs. A side that
    /// deleted the file deletes it. For files that can't be merged, like game assets.
    ResolveConflicts { paths: Vec<String>, keep: Side },
    /// Put the conflicts back into files resolved with [`Action::ResolveConflicts`] or
    /// [`Action::ResolveWithText`] (undo).
    RecreateConflicts { paths: Vec<String> },
    /// Resolve a conflicted text file with `text`, worked out in the app: save it and stage it.
    ResolveWithText { file: String, text: String },
    /// Lock files with Git LFS, so nobody else can push changes to them.
    LockFiles { paths: Vec<String> },
    /// Store files matching `patterns` (like `*.psd`) with Git LFS from now on, and turn
    /// the staged `paths` among them into LFS files.
    TrackWithLfs {
        patterns: Vec<String>,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        paths: Vec<String>,
    },
    /// Throw away the changes to files (untracked ones are deleted). What they were is
    /// kept for [`BACKUP_DAYS`] days, to undo with [`Action::RestoreDiscarded`].
    DiscardFiles { paths: Vec<String> },
    /// Throw away every uncommitted change, deleting new files too (ignored ones stay).
    /// What they were is kept for [`BACKUP_DAYS`] days, to undo with
    /// [`Action::RestoreDiscarded`].
    DiscardAll,
    /// Put back changes thrown away by [`Action::DiscardFiles`], [`Action::DiscardAll`] or
    /// [`Action::ApplyLines`].
    RestoreDiscarded { reference: String },
    /// Stage, unstage or throw away the changes on some lines of `file`: `added` are line
    /// numbers after the change, `removed` before it, as the diff shows them. Thrown away
    /// lines are kept, to undo with [`Action::RestoreDiscarded`].
    ApplyLines {
        file: String,
        mode: LineMode,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        added: Vec<u32>,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        removed: Vec<u32>,
    },
    /// Add patterns (like `*.log` or `Saved/`) to the repository's `.gitignore`.
    IgnorePaths { patterns: Vec<String> },
    /// Take patterns out of `.gitignore` again (undo).
    UnignorePaths { patterns: Vec<String> },
    /// Delete local copies of Git LFS files that aren't needed any more (`git lfs prune`).
    PruneLfs,
    /// Download the files stored with Git LFS that are still pointer files (`git lfs pull`).
    DownloadLfsFiles,
    /// Download only the Git LFS files in the `include` folders (all, when empty) and not
    /// those in `exclude`: this repository's `lfs.fetchinclude` and `lfs.fetchexclude`.
    SetLfsFetchFolders {
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        include: Vec<String>,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        exclude: Vec<String>,
    },
    /// Set git up to use Git LFS (`git lfs install`), then download its files.
    SetUpLfs,
    /// Check out `branch` in a new working tree at `path` (an absolute folder that's new
    /// or empty): an existing local branch, or with `create`, a new one at commit `start`.
    AddWorktree {
        path: String,
        branch: String,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        create: bool,
        #[ts(optional = nullable)]
        #[serde(default)]
        start: Option<String>,
    },
    /// Delete a linked working tree's folder. `force` throws away its uncommitted changes.
    RemoveWorktree {
        path: String,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        force: bool,
    },
    /// Forget working trees whose folders are gone.
    PruneWorktrees,
    /// Open a file's change in the user's diff tool (`git difftool`).
    OpenInDiffTool { source: DiffSource, path: String },
    /// Open a conflicted file in the user's merge tool (`git mergetool`).
    OpenInMergeTool { path: String },
    /// Stop storing files matching these patterns with Git LFS (`git lfs untrack`).
    UntrackWithLfs { patterns: Vec<String> },
    /// Commit as this name and email in this repository (`git config --local`); both
    /// empty go back to the usual ones.
    SetIdentity { name: String, email: String },
    /// Commit, sign and push as one of your identities here: its name and email, how it
    /// signs, the SSH key it pushes with, and its account on the repository's site.
    UseIdentity { identity: IdentitySetup },
    /// Start new commits' messages from `text` here (empty: no template of this repository's own).
    SetCommitTemplate { text: String },
    /// Put one of the project setup check's findings right.
    FixSetup { fix: SetupFix },
    /// Start bisecting between a commit that works (`good`) and one that doesn't (`bad`).
    BisectStart { bad: String, good: String },
    /// Mark the commit being tested (or `id`) good, bad or skipped.
    BisectMark {
        verdict: Verdict,
        #[ts(optional = nullable)]
        id: Option<String>,
    },
    /// Stop bisecting, back where it started.
    BisectReset,
    /// Add a remote called `name` at `url`.
    AddRemote { name: String, url: String },
    /// Rename a remote (its remote branches follow).
    RenameRemote { from: String, to: String },
    /// Remove a remote and its remote branches.
    RemoveRemote { name: String },
    /// Point a remote at another address, or only its pushes (`push`; empty: none of its own).
    SetRemoteUrl {
        name: String,
        url: String,
        push: bool,
    },
    /// Point a remote at a new address that doesn't have some of its remembered branches
    /// (`branches`), and copy them there (with `local`, the branches here that push to it,
    /// and the tags), keep them here as branches, or forget them.
    MoveRemote {
        name: String,
        url: String,
        then: RememberedChoice,
        branches: Vec<String>,
        local: Vec<String>,
    },
    /// Keep remembered branches a remote no longer has (set aside by a fetch, or still a
    /// remote's) as branches here.
    KeepRemembered { references: Vec<String> },
    /// Forget them, with a backup of each in Restore.
    ForgetRemembered { references: Vec<String> },
    /// Check out only these folders (and the files at the top), or every folder when it's
    /// empty.
    SetSparseFolders { folders: Vec<String> },
    /// Save commits as one patch file (oldest first), at `file`.
    SavePatch { ids: Vec<String>, file: String },
    /// Apply a patch file: as commits (`git am`), or as changes to the files (`git apply`).
    ApplyPatch {
        file: String,
        #[serde(rename = "asCommits")]
        as_commits: bool,
    },
    /// Turn one of git's speed-ups for big repositories on or off here.
    SetSpeedUp { which: SpeedUp, on: bool },
    /// Turn on every speed-up git has here.
    SpeedUpAll,
    /// Merge Unity's scenes, prefabs and other YAML files with Smart Merge (`tool`, the
    /// UnityYAMLMerge program) from now on, in this repository.
    SetUpUnityMerge { tool: String },
    /// Stop merging Unity's files with Smart Merge in this repository.
    RemoveUnityMerge,
    /// Merge a conflicted Unity file with Smart Merge (`tool`), and stage it.
    UnitySmartMerge { file: String, tool: String },
    /// Sign commits in this repository: as usual, never, or with a GPG or SSH key.
    SetSigning {
        mode: SigningMode,
        #[ts(optional = nullable)]
        key: Option<String>,
    },
    /// Check out the recorded commit in these submodules (all of them when empty),
    /// setting up those that aren't yet (`git submodule update --init --recursive`).
    UpdateSubmodules {
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        paths: Vec<String>,
    },
    /// Release Git LFS locks, by id (the file may not exist here). `force` releases
    /// someone else's lock.
    UnlockFiles {
        locks: Vec<LockRef>,
        #[ts(as = "Option<_>", optional)]
        #[serde(default)]
        force: bool,
    },
}
