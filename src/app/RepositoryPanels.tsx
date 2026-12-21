// The contents of an open repository's side panels and search results, and the contexts its
// views read: built from what useRepositoryView gives, for RepositoryView.tsx to lay out.
import { useMemo, type ComponentProps, type ReactNode } from "react";
import { isShown } from "../lib/diffTargets";
import { withCoAuthor } from "../lib/commitMessage";
import { pillForEntry, pillRefNames } from "../menus";
import { ComparePanel } from "../components/ComparePanel";
import { RequestFilesPanel } from "../components/RequestFilesPanel";
import { BranchIcon, FolderIcon, LockIcon, PinIcon, StashIcon, SubmoduleIcon, TagIcon } from "../components/Icons";
import { MessageTools } from "../components/MessageTools";
import { SearchResults } from "../components/SearchResults";
import { Sidebar } from "../components/Sidebar";
import { type StripSection } from "../components/sidebar/SidebarStrip";
import { DetailsPane } from "./DetailsPane";
import { OpenRepositoryContext, type OpenRepository } from "./OpenRepository";
import { detailsActionsFor, submoduleMenuItems, worktreeMenuItems } from "./listMenus";
import { IssueTrackerContext } from "../lib/issues";
import { CheckWhyContext, type WhyCheck } from "../components/CheckWhy";
import { ProtectedBranchesContext, protectedName, type ProtectedAs } from "../lib/protectedBranches";
import { GraphColoursContext } from "./useGraphColours";
import type { GraphColours } from "../lib/branchColours";
import { t } from "../i18n";
import type { RepositoryHere } from "./useRepositoryView";

/** What a search of everything found, by kind (shown in the sidebar's place, or over the history). */
export function searchResultsFor(here: RepositoryHere) {
  const { snapshot, search, labelled, showHistory, goTo } = here;
  return search.everything ? (
    <SearchResults
      everything={search.everything}
      commits={labelled}
      hiddenRefs={snapshot.hiddenRefs}
      onGo={(id) => {
        showHistory();
        goTo(id);
      }}
      onKind={search.searchKind}
      onClose={() => {
        search.clear();
        search.focus();
      }}
    />
  ) : null;
}

/** The sidebar: the branches, tags, stashes, worktrees, submodules and locked files, while it's shown. */
export function sidebarFor(here: RepositoryHere) {
  const { snapshot, selection, highlight, settings, counts, lfs, menu, openDialog, act, select, byId, sidebarWidth, strip, canChange, labelled, stacks, worktreeContext, submoduleContext, lockMenu, checkout, sidebarMenu, myLocks, hoverLane, sidebarShown, props } = here;
  return sidebarShown ? (
    <Sidebar
      repoPath={snapshot.path}
      commits={labelled}
      hiddenRefs={snapshot.hiddenRefs}
      visibility={settings.visibility}
      pins={settings.pins}
      selectedId={selection.selectedId}
      width={sidebarWidth}
      aheadBehind={counts.aheadBehind}
      stacks={stacks}
      onSelect={(id) => byId.has(id) && select(id)}
      onActivate={(entry) => checkout({ pill: pillForEntry(entry), commit: byId.get(entry.commitId) })}
      onContextMenu={sidebarMenu}
      onFocus={(entry) => byId.has(entry.commitId) && highlight.highlightHistory(entry.name, entry.commitId)}
      onLaneHover={hoverLane}
      onToggleVisible={(entry) => {
        // A branch with its copies on remotes, which are on the same row.
        const names = pillRefNames(pillForEntry(entry));
        if (names.length === 0) return;
        settings.setHidden(names, settings.soloing ? settings.visibility.solo.includes(names[0]) : !entry.hidden);
      }}
      onShowAll={settings.showAllBranches}
      onPrune={canChange ? () => openDialog({ kind: "prune" }) : null}
      onManageRemotes={snapshot.bare ? null : () => openDialog({ kind: "repoSettings", section: "Remotes" })}
      protectedBranches={settings.protectedBranches}
      locks={lfs.locks?.locks ?? null}
      locksError={lfs.locks?.error ?? null}
      onLockMenu={lockMenu}
      onLockFiles={canChange ? props.lockFiles : null}
      onReleaseMine={canChange && myLocks.length > 0 ? () => act({ kind: "unlockFiles", locks: myLocks.map(({ id, path }) => ({ id, path })), force: false }) : null}
      worktrees={props.worktrees}
      onOpenWorktree={(worktree) => !worktree.current && props.openTab(worktree.path)}
      onWorktreeMenu={(worktree, x, y) => menu.show(x, y, worktreeMenuItems(worktree, worktreeContext))}
      submodules={props.submodules.list}
      onOpenSubmodule={submoduleContext.open}
      onSubmoduleMenu={(submodule, x, y) => menu.show(x, y, submoduleMenuItems(submodule, submoduleContext))}
      reveal={strip.open}
      onSidebarSettings={() => props.openSettings("Sidebar")}
    />
  ) : null;
}

/** The strip's icons, in a narrow window: a section each, as the sidebar has them. */
export function stripSectionsFor(here: RepositoryHere): StripSection[] {
  const { settings, stashCount, locks, props } = here;
  return [
    ...(settings.pins.length > 0 ? [{ id: "pinned", label: t("repositoryView.pinned"), icon: <PinIcon size={16} /> }] : []),
    { id: "branches", label: t("common.branches"), icon: <BranchIcon size={16} /> },
    { id: "tags", label: t("common.tags"), icon: <TagIcon size={16} /> },
    { id: "stashes", label: t("common.stashes"), icon: <StashIcon size={16} />, count: stashCount },
    ...(props.worktrees.length > 1 ? [{ id: "worktrees", label: t("common.worktrees"), icon: <FolderIcon size={16} /> }] : []),
    ...(props.submodules.list.length > 0 ? [{ id: "submodules", label: t("common.submodules"), icon: <SubmoduleIcon size={16} /> }] : []),
    ...(locks ? [{ id: "locks", label: t("common.lockedFiles"), icon: <LockIcon size={16} />, count: locks.length }] : []),
  ];
}

/** The details panel: the open pull request's files, two commits compared, or the selected commits. */
export function detailsFor(here: RepositoryHere) {
  const { snapshot, selection, highlight, actions, preferences, lfs, menu, openDialog, act, byId, canChange, run, setChecksOf, editingMessage, setEditingMessage, squashKey, squashing, setSquashing, squash, requestDetails, requestFiles, requestFetch, requestComments, requestRange, views, comparing, compared, showChanges, shownDiff, fileMenu, notLoaded, goTo, canFetch, detailsOpen, props } = here;
  return props.request ? (
    <RequestFilesPanel
      repoPath={snapshot.path}
      request={props.request}
      details={requestDetails}
      files={requestFiles}
      onOpenFile={views.showRequestChanges}
      comments={requestComments}
      isShown={(path) => Boolean(requestRange && views.overRequest && isShown(shownDiff && { source: shownDiff.source, path: shownDiff.file.path }, { kind: "range", from: requestRange.base, to: requestRange.head }, path))}
      onFetch={requestFetch && canFetch && canChange ? () => act(requestFetch) : null}
      onClose={props.onCloseRequest}
    />
  ) : comparing.request ? (
    <ComparePanel
      comparing={comparing}
      onOpenFile={(file) => compared && showChanges(file, { kind: "range", from: compared.base, to: compared.to.id })}
      isShown={(path) => Boolean(compared && isShown(shownDiff && { source: shownDiff.source, path: shownDiff.file.path }, { kind: "range", from: compared.base, to: compared.to.id }, path))}
      onSelect={goTo}
      hasCommit={(id) => byId.has(id)}
      history={{
        showing: props.missing.showing(comparing.request.from, comparing.request.to),
        onShow: () => comparing.request && props.missing.show({ from: comparing.request.from, to: comparing.request.to }),
        onClose: props.missing.close,
      }}
    />
  ) : detailsOpen ? (
    <DetailsPane
      notify={(text) => props.notify({ text })}
      onShowChecks={setChecksOf}
      editingMessage={editingMessage}
      onStopEditing={() => setEditingMessage(null)}
      squash={squash}
      squashing={squashing === squashKey}
      onSquash={() => setSquashing(squashKey)}
      onStopSquashing={() => setSquashing(null)}
      tab={preferences.detailsTab}
      onTab={preferences.setDetailsTab}
      snapshot={snapshot}
      selection={selection}
      actions={actions}
      canChange={canChange}
      draft={props.draft}
      details={props.details}
      checks={props.checks}
      locks={lfs.locks ? lfs.byPath : null}
      isHistoryFile={highlight.isHistoryFile}
      detailsActions={(commit) => detailsActionsFor(commit, snapshot, canChange, run, openDialog)}
      messageTools={
        <MessageTools
          commits={snapshot.commits}
          you={snapshot.user}
          onUseMessage={async (commit) => {
            const details = await props.details.load(commit.id).catch(() => null);
            props.draft.setDraft((current) => ({ ...current, summary: details?.summary ?? commit.summary, description: details?.body ?? "" }));
          }}
          onAddCoAuthor={(person) => props.draft.setDraft((current) => ({ ...current, description: withCoAuthor(current.description, person) }))}
          openMenu={menu.under}
        />
      }
      openDialog={openDialog}
      onFileMenu={fileMenu}
      onOpenFile={showChanges}
      shownDiff={shownDiff && { source: shownDiff.source, path: shownDiff.file.path }}
      overlaps={props.overlaps}
      onNotLoaded={notLoaded}
      onCompare={comparing.compare}
    />
  ) : null;
}

/** What the views inside a repository's ask for: the repository itself, its protected branches, its issue tracker, and showing why a check failed. */
export function Contexts({
  repository,
  issueTracker,
  checkWhy,
  graphColours,
  children,
}: {
  repository: OpenRepository;
  issueTracker: ComponentProps<typeof IssueTrackerContext.Provider>["value"];
  /** Null where check logs can't be read in the app (on Forgejo servers, for now). */
  checkWhy: ((check: WhyCheck) => void) | null;
  graphColours: GraphColours;
  children: ReactNode;
}) {
  const { protectedBranches, snapshot } = repository;
  // The same until one of them changes, so the labels aren't all drawn again after every action.
  const remotes = snapshot.remotes.join("\n");
  const protectedAs = useMemo<ProtectedAs>(
    () => (label) => protectedName(label, protectedBranches, remotes.split("\n")),
    [protectedBranches, remotes],
  );
  return (
    <OpenRepositoryContext.Provider value={repository}>
      <ProtectedBranchesContext.Provider value={protectedAs}>
        <IssueTrackerContext.Provider value={issueTracker}>
          <CheckWhyContext.Provider value={checkWhy}>
            <GraphColoursContext.Provider value={graphColours}>{children}</GraphColoursContext.Provider>
          </CheckWhyContext.Provider>
        </IssueTrackerContext.Provider>
      </ProtectedBranchesContext.Provider>
    </OpenRepositoryContext.Provider>
  );
}