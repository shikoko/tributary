import { useContext } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import type { Action, CommitRow, DiffSource, FileChange, FileChecks, RepoSnapshot, Worktree } from "../api";
import type { ToastMessage } from "../components/Toast";
import { ancestors, rewritable, showsSome } from "../lib/graph";
import { asksFirst } from "../lib/branchMoves";
import { squashable } from "../lib/squash";
import type { LfsLocks } from "../lib/locks";
import { baseName, joinPath } from "../lib/paths";
import { CiStatesContext } from "../lib/ciStates";
import { PullRequestsContext } from "../lib/pullRequests";
import { openInBrowser } from "../lib/weblinks";
import { branchMove, openInApp, type PullRequest, type Stacked } from "../api";
import { useOpenApps } from "../lib/apps";
import type { MenuContext, OpenDialog } from "../menus";
import type { FileMenuContext } from "./fileMenus";
import { openMenuItems } from "./openMenu";
import type { SubmoduleMenuContext, WorktreeMenuContext } from "./listMenus";
import type { BranchCounts } from "./useBranchCounts";
import type { CompareRequest } from "./useComparison";
import type { Highlight } from "./useHighlight";
import type { RepositorySettings } from "./useRepositorySettings";
import type { RepoError } from "./useRepository";
import { t } from "../i18n";
import { pushDestinations } from "../lib/pushDestinations";
import { useCustomCommandsHere } from "./useCustomCommands";
import { commandRepository, openMenuCommandItems } from "../menus/customCommandItems";

interface Options {
  snapshot: RepoSnapshot;
  /** False while an action runs, or for a bare repository. */
  canChange: boolean;
  counts: BranchCounts;
  act: (action: Action) => Promise<boolean>;
  openDialog: (dialog: OpenDialog) => void;
  showRequest: (pr: PullRequest) => void;
  /** Show what changed when a branch was rewritten. */
  showRewrite: (rewrite: { branch: string; base: string | null }) => void;
  /** Show a commit's checks, each run as a graph of its jobs. */
  showChecks: (commit: CommitRow) => void;
  /** Edit a commit's message, in the details panel: `later` commits after it are made again. */
  editMessage: (commit: CommitRow, later: number) => void;
  /** Squash the selected commits into one: their message is written in the details panel. */
  squash: () => void;
  /** Branches built on other unmerged branches. */
  stacks: Map<string, Stacked>;
  highlight: Highlight;
  settings: RepositorySettings;
  byId: Map<string, CommitRow>;
  worktrees: Worktree[];
  openTab: (path: string) => void;
  compare: (request: CompareRequest | null) => void;
  setError: (error: RepoError | null) => void;
  lfs: LfsLocks;
  checks: FileChecks | null;
  notify: (toast: ToastMessage) => void;
  showChanges: (file: FileChange, source: DiffSource) => void;
  showBlame: (path: string, source: DiffSource) => void;
  updateSubmodules: (paths: string[]) => void;
}

/** What the right-click menus of a repository need: its commits, branches, files, worktrees and submodules. */
export function useRepositoryMenus({
  snapshot,
  canChange,
  counts,
  act,
  openDialog,
  showRequest,
  showRewrite,
  showChecks,
  editMessage,
  squash,
  stacks,
  highlight,
  settings,
  byId,
  worktrees,
  openTab,
  compare,
  setError,
  lfs,
  checks,
  notify,
  showChanges,
  showBlame,
  updateSubmodules,
}: Options) {
  const requests = useContext(PullRequestsContext);
  const ciStates = useContext(CiStatesContext);
  const openApps = useOpenApps();
  const custom = useCustomCommandsHere();
  const run = (action: Action) => act(action);
  const ctx: MenuContext = {
    snapshot,
    canChange,
    localBranches: counts.localBranches,
    branchSyncs: counts.aheadBehind,
    pushDestinations: (branch, tip) => pushDestinations(snapshot, byId, branch, tip),
    run,
    open: openDialog,
    requests,
    showRequest: showRequest,
    showRewrite,
    hasChecks: (id) => ciStates.has(id),
    showChecks,
    editMessage,
    stackOf: (branch: string) => stacks.get(branch),
    focus: highlight.highlightHistory,
    focusAuthor: highlight.highlightAuthor,
    visibility: settings.visibility,
    setHidden: settings.setHidden,
    solo: settings.solo,
    pins: settings.pins,
    togglePin: settings.togglePin,
    protectedBranches: settings.protectedBranches,
    toggleProtected: settings.toggleProtected,
    rewritable: (commit: CommitRow) => rewritable(commit, snapshot, counts.headHistory, byId),
    squashable: (commits: CommitRow[]) => squashable(commits, snapshot, counts.headHistory, byId),
    squash,
    beforeHead: (commit: CommitRow) => commit.id !== snapshot.headCommit && counts.headHistory.has(commit.id),
    // Only some commits shown (a file's history, a search's matches): their parents aren't all loaded.
    reaches: (from, to) => (showsSome(snapshot) || !byId.has(from) || !byId.has(to) ? undefined : ancestors(from, byId).has(to)),
    moveBranch: (branch, target, push) => {
      // Asked of git now, not from what a menu showed: it's what decides whether to ask first.
      branchMove(snapshot.path, branch, target.id).then(
        (check) => {
          if (asksFirst(check, push, settings.protectedBranches.includes(branch))) openDialog({ kind: "moveBranch", branch, target, push, check });
          else void act({ kind: "moveBranchTo", branch, from: check.from, to: target.id, push });
        },
        (error) => notify({ text: String(error) }),
      );
    },
    openUrl: openInBrowser,
    worktrees: worktrees,
    openWorktree: openTab,
    compare: compare,
    notify: (text) => notify({ text }),
    customCommands: custom
      ? {
          list: custom.list,
          addresses: custom.addressesOf(snapshot.path),
          pick: (command, target) => void custom.pick(command, target, commandRepository(snapshot)),
          add: (place) => custom.edit(null, place),
          manage: custom.openSettings,
        }
      : undefined,
  };
  const fileMenuContext: FileMenuContext = {
    snapshot,
    canChange,
    run,
    openDialog,
    showHistory: (file) => highlight.showHistory(file).catch((e) => setError({ message: String(e) })),
    locks: lfs.locks ? lfs.byPath : null,
    checks: checks,
    reveal: (path) => revealItemInDir(joinPath(snapshot.path, path)).catch(() => notify({ text: t("useRepositoryMenus.basenameIsntInTheWorkingTree", { baseName: baseName(path) }) })),
    editor: openApps.editor,
    openInEditor: (path) => openApps.editor && openInApp(openApps.editor.id, snapshot.path, path).catch((e) => notify({ text: String(e) })),
    showChanges,
    showBlame,
  };
  const worktreeContext: WorktreeMenuContext = {
    canChange,
    open: openTab,
    reveal: (path) => revealItemInDir(path).catch(() => notify({ text: t("useRepositoryMenus.pathIsntThereAnyMore", { path }) })),
    remove: (worktree) => openDialog({ kind: "removeWorktree", worktree }),
    prune: () => act({ kind: "pruneWorktrees" }),
  };
  const submoduleContext: SubmoduleMenuContext = {
    canChange,
    open: (submodule) => openTab(joinPath(snapshot.path, submodule.path)),
    update: updateSubmodules,
    stage: (path) => act({ kind: "stage", paths: [path] }),
    reveal: (submodule) => revealItemInDir(joinPath(snapshot.path, submodule.path)).catch(() => notify({ text: t("useRepositoryMenus.submodulepathIsntThere", { submodulePath: submodule.path }) })),
  };
  // The toolbar's Open menu.
  const openMenu = () =>
    openMenuItems({
      snapshot,
      editor: openApps.editor,
      terminal: openApps.terminal,
      reveal: () => revealItemInDir(snapshot.path).catch((e) => setError({ message: String(e) })),
      openIn: (app) => openInApp(app.id, snapshot.path).catch((e) => notify({ text: String(e) })),
      notify: (text) => notify({ text }),
      custom: custom
        ? openMenuCommandItems(custom.list, commandRepository(snapshot), custom.addressesOf(snapshot.path), (command) => void custom.pick(command, { kind: "head" }, commandRepository(snapshot)))
        : [],
    });
  return { ctx, fileMenuContext, worktreeContext, submoduleContext, openMenu };
}
