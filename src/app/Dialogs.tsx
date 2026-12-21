// The dialogs over a repository: the one open, by its kind. Each is in dialogs/, with the
// others about the same things.
import { type OpenDialog } from "../menus";
import { ApplyPatch, Bisect, GoToCommit, InteractiveRebase, Recover, Reset, Restore, SplitCommit, TakeUpstream } from "./dialogs/historyDialogs";
import { CreatePullRequest, DropStash, ForceUnlock, IgnoreReason, LocalHistory, NewWorktree, ProjectSetup, PruneLfs, ReleaseNotes, RemoveWorktree, RepoSize, Shelves, Stash, StopEditing } from "./dialogs/workDialogs";
import { ChooseUpstream, DeleteBranch, DeleteRemoteBranch, DeleteRemoteTag, DeleteTag, ForcePush, KeepRemembered, MoveBranch, NewBranch, ProtectedAction, Prune, PushBranches, PushTags, Rename, Tag } from "./dialogs/branchDialogs";

/** The dialogs shown elsewhere: cloning on the start screen, and a repository's settings in RepositoryView. */
type Elsewhere = "clone" | "repoSettings";
type Kind = Exclude<NonNullable<OpenDialog>["kind"], Elsewhere>;
/** What a dialog over the repository is given: which it is, and what it was opened with. */
export type Shown<K extends Kind> = { dialog: Extract<NonNullable<OpenDialog>, { kind: K }> };

/** Each dialog over a repository, by its kind. Every kind has one, or is shown elsewhere. */
const DIALOGS: { [K in Kind]: (props: Shown<K>) => React.ReactNode } = {
  goToCommit: GoToCommit,
  bisect: Bisect,
  createPullRequest: CreatePullRequest,
  reset: Reset,
  newBranch: NewBranch,
  tag: Tag,
  interactiveRebase: InteractiveRebase,
  ignoreReason: IgnoreReason,
  localHistory: LocalHistory,
  shelves: Shelves,
  projectSetup: ProjectSetup,
  repoSize: RepoSize,
  releaseNotes: ReleaseNotes,
  splitCommit: SplitCommit,
  prune: Prune,
  restore: Restore,
  protectedAction: ProtectedAction,
  chooseUpstream: ChooseUpstream,
  forcePush: ForcePush,
  moveBranch: MoveBranch,
  stash: Stash,
  rename: Rename,
  deleteBranch: DeleteBranch,
  deleteRemoteBranch: DeleteRemoteBranch,
  deleteTag: DeleteTag,
  deleteRemoteTag: DeleteRemoteTag,
  stopEditing: StopEditing,
  pushTags: PushTags,
  pushBranches: PushBranches,
  keepRemembered: KeepRemembered,
  takeUpstream: TakeUpstream,
  forceUnlock: ForceUnlock,
  applyPatch: ApplyPatch,
  recover: Recover,
  pruneLfs: PruneLfs,
  dropStash: DropStash,
  newWorktree: NewWorktree,
  removeWorktree: RemoveWorktree,
};

/** The dialog that's open over a repository, if any. */
export function RepositoryDialogs({ dialog }: { dialog: OpenDialog }) {
  if (!dialog || dialog.kind === "clone" || dialog.kind === "repoSettings") return null;
  const Dialog = DIALOGS[dialog.kind] as (props: { dialog: typeof dialog }) => React.ReactNode;
  return <Dialog dialog={dialog} />;
}
