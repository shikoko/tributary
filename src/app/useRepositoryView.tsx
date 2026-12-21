// What an open repository's view works out: its state, what its buttons and menus do, and
// what its parts show. RepositoryView.tsx lays them out, with the side panels' contents from
// RepositoryPanels.tsx.
import { useEditingDraft } from "./useEditingDraft";
import { useContext, useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import { onCommitDrop } from "../lib/drag";
import { fullRefName, rebasedUpstream, teamPulse, type Action, type CommitRow, type DiffSource, type FileChange, type Lock, type RequestConversation, type RequestDetails } from "../api";
import { useLaneHover } from "../lib/lanes";
import { entryCommit, labelledRows, type RefEntry } from "../lib/refs";
import { squashable } from "../lib/squash";
import { checkoutFor, pillForEntry, pillMenu, pillRefNames } from "../menus";
import { useTours } from "./useTours";
import { useFileViews, type RequestRange } from "./useFileViews";
import { useRequestFiles } from "./useRequestFiles";
import { commentsByFile } from "../lib/reviewThreads";
import type { ChecksOf } from "../components/ChecksView";
import { type RewriteShown } from "./ListOverlays";
import { useStacks } from "./useStacks";
import { accountSection } from "./useAccounts";
import { useRepositoryMenus } from "./useRepositoryMenus";
import { EyeIcon, PlusIcon } from "../components/Icons";
import { sidebarLists } from "../components/sidebar/refTree";
import { useSidebarStrip } from "./useSidebarStrip";
import { type OpenRepository } from "./OpenRepository";
import { fileMenuItems, lockMenuItems } from "./fileMenus";
import { effectiveTracker, type TrackerSetting } from "../lib/issues";
import { useRepoSetting } from "../lib/repoPrefs";
import { webRemote } from "../lib/weblinks";
import { type WhyCheck } from "../components/CheckWhy";
import { CHANGES_WIDTH, DETAILS_WIDTH } from "./usePreferences";
import { ThemeContext } from "./useAppearance";
import { useGoToCommit } from "./useGoToCommit";
import { useSinceLastHere } from "./useSinceLastHere";
import { useGraphColours } from "./useGraphColours";
import { useCustomCommandsHere } from "./useCustomCommands";
import { accountOn } from "../lib/identities";
import { t } from "../i18n";
import { whileCurrent } from "../lib/whileCurrent";
import type { RepositoryViewProps } from "./RepositoryView";

/** An open repository's state and handlers, for RepositoryView and its panels. */
export function useRepositoryView(props: RepositoryViewProps) {
  const { snapshot, repo, selection, search, highlight, actions, settings, preferences, counts, lfs, menu, openDialog } = props;
  const { act, running, runningLabel } = actions;
  const { select, byId, selectedIds, selectedCommits } = selection;
  useEditingDraft(snapshot, props.draft, select);
  const { sidebarOpen, setSidebarOpen, sidebarWidth, setSidebarWidth, detailsWidth, setDetailsWidth, activityOpen, setActivityOpen } = preferences;
  // Where the history starts across the window, for the search box to start there too. It
  // moves with the sidebar (shown, hidden, a strip, resized) and the window.
  const customCommands = useCustomCommandsHere();
  const centerPane = useRef<HTMLDivElement>(null);
  const [historyLeft, setHistoryLeft] = useState<number | null>(null);
  useEffect(() => {
    const pane = centerPane.current;
    if (!pane) return;
    const measure = () => setHistoryLeft(Math.round(pane.getBoundingClientRect().left));
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [preferences.simpleMode]);
  // In a narrow window, the sidebar is a strip of icons, and opens over the list from them.
  const strip = useSidebarStrip();
  const canChange = !snapshot.bare && running === null;
  const run = (action: Action) => act(action);
  // The identity says which account pushes, and it's the one in use: no need for the account's own chip.
  const usedAccount = props.account.control.account;
  const identityAccount = props.identity.control.current ? accountOn(props.identity.control.current, usedAccount?.host) : null;
  const identitySaysAccount = Boolean(identityAccount && usedAccount?.user && identityAccount.user.toLowerCase() === usedAccount.user.toLowerCase());
  // Guided tours: Getting started for someone new, others offered as you reach their features.
  // Each commit's colours and its lines', for the graph, the labels and the details.
  const graphColours = useGraphColours(snapshot.commits);
  // Branch, tag and stash labels, including the ones on commits a file's history leaves out.
  const labelled = useMemo(() => labelledRows({ commits: snapshot.commits, unlisted: snapshot.unlisted }), [snapshot.commits, snapshot.unlisted]);
  const people = useMemo(() => new Set(snapshot.commits.slice(0, 200).map((commit) => commit.authorEmail)).size, [snapshot.commits]);
  const tours = useTours({
    preferences,
    facts: {
      simple: preferences.simpleMode,
      people,
      usesLfs: Boolean(props.checks?.usesLfs || (lfs.locks?.locks.length ?? 0) > 0),
      actions: props.history.entries.length,
    },
    busy: Boolean(props.dialog) || running !== null || props.teamOpen || props.forks.open || props.request !== null,
    openSidebar: () => setSidebarOpen(true),
  });
  /** Sizes when a panel resize started. */
  const resizeStart = useRef({ sidebar: 0, details: 0 });
  // The repository's issue tracker: the one chosen in its settings, or its remote's issues.
  const [trackerSetting] = useRepoSetting<TrackerSetting>("issueTracker", snapshot.path, null);
  const issueTracker = useMemo(
    () => ({ repoPath: snapshot.path, tracker: effectiveTracker(trackerSetting, snapshot), remote: webRemote(snapshot) }),
    // The remotes are what matters of the snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trackerSetting, snapshot.path, snapshot.webRemotes, snapshot.upstream?.name],
  );

  /** Branches built on other unmerged branches. */
  const stacks = useStacks(snapshot);
  /** A branch whose rewrite is shown over the list (what changed when it was force-pushed). */
  const [rewrite, setRewrite] = useState<RewriteShown | null>(null);
  /** A commit whose checks are shown over the list, each run as a graph. */
  const [checksOf, setChecksOf] = useState<ChecksOf | null>(null);
  // A commit whose message is edited in the details panel, in place of it, and how many
  // commits after it are made again; it ends when another commit is shown.
  const [editingMessage, setEditingMessage] = useState<{ id: string; later: number } | null>(null);
  if (editingMessage && selection.selectedId !== editingMessage.id) setEditingMessage(null);
  // The selected commits squashed into one, with its message written in the details panel;
  // it ends when the selection changes.
  const squashKey = selectedCommits.map((commit) => commit.id).join(" ");
  const [squashing, setSquashing] = useState<string | null>(null);
  if (squashing !== null && squashing !== squashKey) setSquashing(null);
  const squash = useMemo(() => squashable(selectedCommits, snapshot, counts.headHistory, byId), [selectedCommits, snapshot, counts.headHistory, byId]);
  // The failed check whose log is shown (CheckWhy), from wherever it was asked for.
  const [why, setWhy] = useState<WhyCheck | null>(null);
  const shownIn = useRef(snapshot.path);
  if (shownIn.current !== snapshot.path) {
    shownIn.current = snapshot.path;
    if (rewrite) setRewrite(null);
    if (checksOf) setChecksOf(null);
  }
  // A pull request, the team view or your forks opened since: it's shown, not the checks over it.
  const othersShown = useRef<unknown[]>([props.request, props.teamOpen, props.forks.open]);
  if (othersShown.current[0] !== props.request || othersShown.current[1] !== props.teamOpen || othersShown.current[2] !== props.forks.open) {
    othersShown.current = [props.request, props.teamOpen, props.forks.open];
    if ((props.request || props.teamOpen || props.forks.open) && checksOf) setChecksOf(null);
  }

  // The open pull request, as its site says (its view reads it), and its files, read here
  // from its two commits: listed in the details panel, their changes opening over it.
  const requestKey = props.request ? `${props.request.remote}/${props.request.number}` : null;
  const [requestLoaded, setRequestLoaded] = useState<{ key: string; details: RequestDetails } | null>(null);
  const requestDetails = requestLoaded && requestLoaded.key === requestKey ? requestLoaded.details : null;
  // Asked again after each reload while its commits aren't here, as after fetching them.
  const requestFiles = useRequestFiles(snapshot.path, requestDetails, snapshot);
  // Fetching the pull request's own commits, from the remote it's on: a fork's too (Bitbucket
  // keeps no ref for them, so its branch is fetched).
  const requestFetch: Action | null =
    props.request && requestDetails
      ? { kind: "fetchRequest", remote: props.request.remote, number: props.request.number, forge: props.request.forge, base: requestDetails.base, branch: requestDetails.branch }
      : null;
  // Its conversation, as last read: its comments on lines show in its files' changes, and how many each file has.
  const [requestTalk, setRequestTalk] = useState<{ key: string; conversation: RequestConversation; onReplied: (message: string) => void } | null>(null);
  const requestConversation = requestTalk && requestTalk.key === requestKey ? requestTalk : null;
  const requestComments = useMemo(() => (requestConversation ? commentsByFile(requestConversation.conversation.comments) : null), [requestConversation]);
  const requestRange: RequestRange | null = useMemo(() => {
    const { key, comparison } = requestFiles;
    if (!props.request || !key || !comparison?.base || !requestDetails?.headSha) return null;
    return { key, base: comparison.base, head: requestDetails.headSha, files: comparison.files, label: `${requestDetails.branch} → ${requestDetails.base}` };
  }, [requestFiles, requestDetails, props.request]);

  // A file's changes, who changed each line, and two commits compared.
  const views = useFileViews({
    request: requestRange,
    snapshot,
    selection,
    details: props.details,
    highlight,
    byId,
    closeOthers: () => {
      if (props.teamOpen) props.onCloseTeam();
      if (props.forks.open) props.forks.onClose();
      if (props.request) props.onCloseRequest();
      setRewrite(null);
      setChecksOf(null);
    },
  });
  const { comparing, compared, showChanges, showBlame, shownDiff } = views;
  // A search finds commits in the history, so what's shown over it (a pull request, a
  // commit's checks, the team, a file's changes or who changed its lines) makes way. A
  // history rewrite being planned stays: closing it would lose the plan.
  const showHistory = () => {
    if (props.teamOpen) props.onCloseTeam();
    if (props.forks.open) props.forks.onClose();
    if (props.request) props.onCloseRequest();
    setChecksOf(null);
    views.closeDiff();
    views.closeBlame();
  };

  // Who committed this week, for the status bar: read again when the commits change (after a fetch, say).
  const [pulse, setPulse] = useState<{ path: string; people: number; commits: number } | null>(null);
  useEffect(() => {
    return whileCurrent(teamPulse(snapshot.path, 7), (found) => setPulse({ path: snapshot.path, ...found }), () => {});
  }, [snapshot.path, snapshot.commits]);

  // What the commit, branch, file and list menus need.
  const { ctx, fileMenuContext, worktreeContext, submoduleContext, openMenu } = useRepositoryMenus({
    snapshot,
    canChange,
    counts,
    act,
    openDialog,
    showRequest: props.onShowRequest,
    showRewrite: setRewrite,
    showChecks: setChecksOf,
    editMessage: (commit, later) => {
      // In the details panel, with the commit shown there.
      if (props.request) props.onCloseRequest();
      if (comparing.request) comparing.compare(null);
      select(commit.id);
      setEditingMessage({ id: commit.id, later });
    },
    squash: () => {
      // In the details panel, in place of the selected commits' buttons.
      if (props.request) props.onCloseRequest();
      if (comparing.request) comparing.compare(null);
      setSquashing(squashKey);
    },
    stacks,
    highlight,
    settings,
    byId,
    worktrees: props.worktrees,
    openTab: props.openTab,
    compare: comparing.compare,
    setError: repo.setError,
    lfs,
    checks: props.checks,
    notify: props.notify,
    showChanges,
    showBlame,
    updateSubmodules: props.submodules.update,
  });
  const fileMenu = (file: FileChange, x: number, y: number, source: DiffSource) => menu.show(x, y, fileMenuItems(fileMenuContext, file, source));
  const lockMenu = (lock: Lock, x: number, y: number) => menu.show(x, y, lockMenuItems(fileMenuContext, lock));
  const checkout = (entry: { pill: Parameters<typeof checkoutFor>[1]; commit: CommitRow | undefined }) => {
    const action = entry.commit && checkoutFor(ctx, entry.pill, entry.commit);
    if (!action || !canChange) return;
    // A remote branch whose local branch has diverged from it: when it was rebased elsewhere
    // with the local branch's commits, its version is offered in their place first.
    const diverged =
      action.kind === "checkoutRemoteBranch"
        ? [...counts.aheadBehind].find(([, sync]) => sync.upstream === action.name && sync.ahead > 0 && sync.behind > 0)?.[0]
        : undefined;
    if (!diverged) {
      act(action);
      return;
    }
    rebasedUpstream(snapshot.path, diverged).then(
      (found) => {
        if (found) openDialog({ kind: "takeUpstream", found, checkout: true });
        else act(action);
      },
      () => act(action),
    );
  };
  const sidebarMenu = (entry: RefEntry, x: number, y: number) => {
    const name = fullRefName(entry);
    const commit = entryCommit(entry, byId, labelled);
    if (entry.hidden || !commit) {
      // A hidden branch: its commit may not even be loaded.
      if (!name) return;
      menu.show(x, y, [
        { label: t("repositoryView.showEntryname", { entryName: entry.name }), icon: <EyeIcon />, onSelect: () => settings.setHidden(pillRefNames(pillForEntry(entry)), false) },
        {
          label: settings.pins.includes(name) ? t("repositoryView.unpinEntryname", { entryName: entry.name }) : t("repositoryView.pinEntrynameInTheSidebar", { entryName: entry.name }),
          icon: <PlusIcon />,
          onSelect: () => settings.togglePin(name),
        },
      ]);
      return;
    }
    menu.show(x, y, pillMenu(ctx, pillForEntry(entry), commit));
  };
  // A commit's Changes tab, every file's changes, has a wider panel of its own.
  const changesShown =
    preferences.detailsTab === "changes" &&
    !props.request &&
    !comparing.request &&
    !selection.multi &&
    selection.selected !== undefined &&
    selection.selected.kind !== "worktree" &&
    editingMessage?.id !== selection.selected.id;
  const panelWidth = changesShown ? preferences.changesWidth : detailsWidth;
  /** The widest the Changes tab gets: as in changes.css, so the commit list keeps some room. */
  const widestChanges = () => Math.min(1200, Math.round(window.innerWidth * 0.6));
  const panelResize = (panel: "sidebar" | "details") => ({
    onResizeStart: () => (resizeStart.current = { sidebar: sidebarWidth, details: changesShown ? Math.min(panelWidth, widestChanges()) : panelWidth }),
    onResize: (delta: number) =>
      panel === "sidebar"
        ? setSidebarWidth(Math.round(Math.min(480, Math.max(160, resizeStart.current.sidebar + delta))))
        : changesShown
          ? preferences.setChangesWidth(Math.round(Math.min(widestChanges(), Math.max(360, resizeStart.current.details - delta))))
          : setDetailsWidth(Math.round(Math.min(720, Math.max(300, resizeStart.current.details - delta)))),
    onReset: () => (panel === "sidebar" ? setSidebarWidth(220) : changesShown ? preferences.setChangesWidth(CHANGES_WIDTH) : setDetailsWidth(DETAILS_WIDTH)),
  });

  const myLocks = lfs.locks?.locks.filter((lock) => lock.mine) ?? [];
  // What arrived since you were last here, said in a banner and marked beside the scrollbar.
  const sinceHere = useSinceLastHere(snapshot, myLocks.map((lock) => lock.path));
  const notLoaded = () => props.notify({ text: t("repositoryView.thatCommitIsntLoadedLoadMore") });
  // Go to Commit, and links to commits that aren't loaded yet (a parent, a commit a message
  // mentions): older history loads until they are.
  const { goTo } = useGoToCommit({
    snapshot,
    load: repo.load,
    select,
    onMissing: (reason) =>
      props.notify({
        text:
          reason === "far"
            ? t("repositoryView.thatCommitIsTooFarBack")
            : snapshot.paths.length
              ? t(highlight.focus?.kind === "path" && highlight.focus.folder ? "repositoryView.thatCommitDidntChangeThisFolder" : "repositoryView.thatCommitDidntChangeThisFile")
              : snapshot.only.length
                ? t("repositoryView.thatCommitDoesntMatchTheSearch")
                : t("repositoryView.thatCommitIsntInTheGraph"),
      }),
  });
  /** The status bar's "changed elsewhere": the branches, and your files on each. */
  const [elsewhereAt, setElsewhereAt] = useState<HTMLElement | null>(null);
  // The View button at the end of the column headings, which the View panel opens under.
  const viewButton = useRef<HTMLButtonElement>(null);
  const { theme } = useContext(ThemeContext);
  // The branch or tag label the pointer is on: its lanes light up in the graph.
  const [laneLabel, hoverLane, putOutLanes] = useLaneHover();
  // A dialog (one a label's double-click opened, say) covers the label the pointer was on:
  // its lane goes out as the dialog comes up. The browser says the pointer left the label only
  // when it next looks at what's under it, which WebKit does a moment later: until then, the
  // lane would light up or stay lit behind the dialog. Before paint, so they come up together.
  useLayoutEffect(() => {
    if (props.dialog) putOutLanes();
  }, [props.dialog, putOutLanes]);
  // A commit dragged onto a local branch's label is cherry-picked onto it (with Undo). The
  // label moves to the new commit's row, so the pointer never leaves it: its lane goes out here.
  const dropCommit = useRef<(id: string, branch: string) => void>(() => {});
  dropCommit.current = (id, branch) => {
    hoverLane(null);
    if (canChange) act({ kind: "cherryPickOnto", id, branch });
  };
  useEffect(() => onCommitDrop((id, branch) => dropCommit.current(id, branch)), []);
  const showBranch = (branch: string) => {
    const tip = labelled.find((commit) => commit.refs.some((ref) => (ref.kind === "branch" || ref.kind === "remote") && ref.name === branch));
    if (!tip) return notLoaded();
    select(tip.id);
    highlight.highlightHistory(branch, tip.id);
  };
  const activityHere = props.activity.entries;
  const lastHere = [...activityHere].reverse().find((entry) => entry.folder === snapshot.path && !entry.background);
  const canFetch = !snapshot.bare && snapshot.remotes.length > 0;

  // Your forks aren't about this repository: while they're open, its side panels make way
  // for them, and come back as they were when they close.
  const sidebarShown = sidebarOpen && !props.forks.open;
  // The strip's icons: a section each, as the sidebar has them.
  const stashCount = useMemo(() => sidebarLists(labelled, snapshot.hiddenRefs).stashes.length, [labelled, snapshot.hiddenRefs]);
  const locks = lfs.locks?.locks ?? null;
  const detailsOpen = !props.forks.open && Boolean(props.request || comparing.request || selection.selected || selection.multi);

  // What's shown over the repository (its dialogs and banners) takes what it needs from here.
  const repository: OpenRepository = {
    snapshot,
    byId,
    branchLabel: snapshot.headBranch ?? "HEAD",
    protectedHead: settings.protectedHead,
    protectedBranches: settings.protectedBranches,
    pins: settings.pins,
    localBranches: [...counts.localBranches],
    worktrees: props.worktrees,
    loadDetails: props.details.load,
    act,
    push: () => act({ kind: "push", force: false }),
    select,
    goTo,
    openDialog,
    closeDialog: () => openDialog(null),
    finished: (message, undo) => {
      openDialog(null);
      actions.finished(message, undo, repo.refresh);
    },
    notify: (text) => props.notify({ text }),
    locksChanged: () => lfs.refresh(true),
    openTab: props.openTab,
    requestCreated: props.onRequestCreated,
    signIn: (forge) => {
      openDialog(null);
      props.openSettings(accountSection(forge));
    },
    openSettings: (section) => props.openSettings(section),
    showRewrite: (branch) => setRewrite({ branch, base: null }),
  };

  return {
    snapshot, repo, selection, search, highlight, actions, settings, preferences, counts, lfs, menu, openDialog, act, running, runningLabel, select,
    byId, selectedIds, selectedCommits, sidebarOpen, setSidebarOpen, sidebarWidth, activityOpen, setActivityOpen, customCommands, centerPane,
    historyLeft, strip, canChange, run, identitySaysAccount, graphColours, labelled, tours, issueTracker, stacks, rewrite, setRewrite, checksOf,
    setChecksOf, editingMessage, setEditingMessage, squashKey, squashing, setSquashing, squash, why, setWhy, requestKey, setRequestLoaded,
    requestDetails, requestFiles, requestFetch, setRequestTalk, requestConversation, requestComments, requestRange, views, comparing, compared,
    showChanges, shownDiff, showHistory, pulse, ctx, worktreeContext, submoduleContext, openMenu, fileMenu, lockMenu, checkout, sidebarMenu,
    changesShown, panelWidth, panelResize, myLocks, sinceHere, notLoaded, goTo, elsewhereAt, setElsewhereAt, viewButton, theme, laneLabel, hoverLane,
    showBranch, activityHere, lastHere, canFetch, sidebarShown, stashCount, locks, detailsOpen, repository, props,
  };
}

/** What useRepositoryView gives: what an open repository's view and its panels show. */
export type RepositoryHere = ReturnType<typeof useRepositoryView>;
