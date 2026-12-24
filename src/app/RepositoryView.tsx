import type { ForksControl } from "./ListOverlays";
import { usePresence } from "../lib/usePresence";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { PAGE_SIZE, type Action, type FileChecks, type Overlap, type PullRequest, type RepoSnapshot, type Worktree } from "../api";
import type { LfsLocks } from "../lib/locks";
import { commitMenu, dropChoice, dropMenu, pillMenu, selectionMenu, type OpenDialog } from "../menus";
import { ActivityPanel } from "../components/ActivityPanel";
import { SimpleView } from "../components/SimpleView";
import { TourOffer, TourOverlay } from "../components/TourOverlay";
import { CommitList } from "../components/CommitList";
import { ElsewherePanel } from "../components/ElsewherePanel";
import { RepoSettingsDialog } from "../components/RepoSettingsDialog";
import { EMPTY_DRAFT } from "../components/worktree/CommitBox";
import { ListOverlays } from "./ListOverlays";
import { BranchIcon, ShieldIcon, StashIcon, TagIcon } from "../components/Icons";
import { protectedName } from "../lib/protectedBranches";
import { useCarryOn } from "./useCarryOn";
import { ResizeHandle } from "../components/ResizeHandle";
import { SidebarStrip } from "../components/sidebar/SidebarStrip";
import { StatusBar } from "../components/StatusBar";
import type { ToastMessage } from "../components/Toast";
import { Toolbar, type RemoteAction } from "../components/Toolbar";
import { RepositoryDialogs } from "./Dialogs";
import { columnMenuItems, pushMenuItems } from "./listMenus";
import { pushDestinations } from "../lib/pushDestinations";
import { RepositoryBanners } from "./RepositoryBanners";
import { effectiveTracker } from "../lib/issues";
import { openInBrowser } from "../lib/weblinks";
import { CheckWhy } from "../components/CheckWhy";
import type { ActionHistory } from "./useActionHistory";
import { undoState } from "../lib/history";
import type { ListPlace } from "../lib/place";
import { repositoryBranches } from "../lib/branchesToProtect";
import type { Actions } from "./useActions";
import type { BranchCounts } from "./useBranchCounts";
import type { CommitDetailsCache } from "./useCommitDetails";
import type { Draft } from "./useDraft";
import type { Highlight } from "./useHighlight";
import type { LfsHealthState } from "./useLfsHealth";
import type { LockRelease } from "./useLockRelease";
import type { ContextMenuState } from "./useMenus";
import { type Preferences } from "./usePreferences";
import type { Repository } from "./useRepository";
import type { RepositorySettings } from "./useRepositorySettings";
import type { Search } from "./useSearch";
import type { Submodules } from "./useSubmodules";
import type { Selection } from "./useSelection";
import type { ActivityLog } from "./useWindowEvents";
import { ViewPanel } from "../components/ViewPanel";
import { RepoAccountChip } from "../components/RepoAccountChip";
import { IdentityChip } from "../components/IdentityChip";
import type { RepoAccountControl } from "./useRepoAccount";
import type { RepoIdentityControl } from "./useIdentities";
import type { Missing } from "./useMissing";
import { type Identity } from "../lib/identities";
import { forgeOf } from "../lib/sites";
import type { SignedInAccount } from "./useAccounts";
import { t } from "../i18n";
import { useRepositoryView } from "./useRepositoryView";
import { Contexts, detailsFor, searchResultsFor, sidebarFor, stripSectionsFor } from "./RepositoryPanels";

const REMOTE_ACTIONS: Record<RemoteAction, Action> = {
  fetch: { kind: "fetch" },
  pull: { kind: "pull" },
  push: { kind: "push", force: false },
  sync: { kind: "sync" },
};

export interface RepositoryViewProps {
  snapshot: RepoSnapshot;
  /** The bar that says the window was loaded again, when it was (useLoadedAgain). */
  loadedAgain: React.ReactNode;
  repo: Repository;
  selection: Selection;
  search: Search;
  /** The commits a branch is missing, listed on their own from Compare. */
  missing: Missing;
  highlight: Highlight;
  actions: Actions;
  settings: RepositorySettings;
  preferences: Preferences;
  counts: BranchCounts;
  lfs: LfsLocks;
  lfsHealth: LfsHealthState;
  lockRelease: LockRelease;
  /** Files you're changing that other branches also changed. */
  overlaps: Overlap[];
  submodules: Submodules;
  checks: FileChecks | null;
  worktrees: Worktree[];
  details: CommitDetailsCache;
  draft: Draft;
  activity: ActivityLog;
  /** What you did in each repository, with undo. */
  history: ActionHistory;
  place: { initial: ListPlace | null; onScroll: (place: ListPlace) => void };
  dialog: OpenDialog;
  openDialog: (dialog: OpenDialog) => void;
  menu: ContextMenuState;
  /** Open a repository (another working tree, say) in its tab. */
  openTab: (path: string) => void;
  closeTab: (path: string) => void;
  /** Choose files to lock with Git LFS. */
  lockFiles: () => void;
  /** Open Settings, at a section (like "Diff and merge"). */
  openSettings: (section?: string) => void;
  /** Open the Themes window. */
  openThemes: () => void;
  notify: (toast: ToastMessage) => void;
  /** The team activity view (from the View menu). */
  teamOpen: boolean;
  onCloseTeam: () => void;
  onToggleTeam: () => void;
  /** Your forks (the toolbar's Forks button, when Settings shows them). */
  forks: ForksControl;
  /** The account the repository signs in as on its site (in the status bar, to switch). */
  account: { control: RepoAccountControl; signedIn: SignedInAccount[]; onSignInAnother: () => void };
  /** The identity the repository commits as (in the status bar and its settings, to change). */
  identity: { control: RepoIdentityControl; list: Identity[]; onNew: () => void; onManage: () => void };
  /** The View panel (from the View button, the View menu or the keyboard). */
  viewOpen: boolean;
  onToggleView: () => void;
  onCloseView: () => void;
  /** A pull request shown over the commit list. */
  request: PullRequest | null;
  onShowRequest: (pr: PullRequest) => void;
  onCloseRequest: () => void;
  /** A pull request was opened from the app. */
  onRequestCreated: (pr: PullRequest) => void;
}

/** An open repository: the toolbar, the sidebar, the commit list and graph, the details, and the status bar. */
export function RepositoryView(props: RepositoryViewProps) {
  const here = useRepositoryView(props);
  const {
    snapshot, repo, selection, search, highlight, actions, settings, preferences, counts, lfs, menu, openDialog, act, running, runningLabel, select,
    byId, selectedIds, selectedCommits, sidebarOpen, setSidebarOpen, sidebarWidth, activityOpen, setActivityOpen, customCommands, centerPane,
    historyLeft, strip, canChange, run, identitySaysAccount, graphColours, tours, issueTracker, rewrite, setRewrite, checksOf, setChecksOf, why,
    setWhy, requestKey, setRequestLoaded, setRequestTalk, requestConversation, views, comparing, showHistory, pulse, ctx, openMenu, checkout,
    changesShown, panelWidth, panelResize, sinceHere, notLoaded, goTo, elsewhereAt, setElsewhereAt, viewButton, theme, tryTheme, laneLabel, hoverLane,
    showBranch, activityHere, lastHere, canFetch, sidebarShown, repository, detailsOpen
  } = here;
  const carryOn = useCarryOn(snapshot, props.draft, act);
  const searchResults = searchResultsFor(here);
  // The side panels slide open and closed (see usePresence).
  const sidebarPanel = usePresence(sidebarShown, sidebarFor(here));
  const stripSections = stripSectionsFor(here);
  const detailsPanel = usePresence(detailsOpen, detailsFor(here));

  return (
    <Contexts repository={repository} issueTracker={issueTracker} checkWhy={setWhy} graphColours={graphColours}>
      {!preferences.simpleMode && (
        <Toolbar
          historyLeft={historyLeft}
          snapshot={snapshot}
          running={running === "fetch" || running === "pull" || running === "push" ? running : null}
          ahead={counts.ahead}
          behind={counts.behind}
          aheadCommits={counts.aheadCommits}
          behindCommits={counts.behindCommits}
          search={search.position}
          searchInput={search.input}
          onSearch={(text) => {
            if (text.trim()) showHistory();
            search.search(text);
          }}
          onSearchStep={(by) => {
            showHistory();
            search.step(by);
          }}
          onSearchMode={search.setMode}
          onRemote={(action) => act(REMOTE_ACTIONS[action])}
          onPushMenu={(anchor) => {
            const branch = snapshot.headBranch;
            const destinations = branch ? pushDestinations(snapshot, byId, branch, snapshot.headCommit) : [];
            const pushTo = (remote: string) => branch && act({ kind: "pushTo", branch, remote });
            menu.under(anchor, pushMenuItems(() => act({ kind: "push", force: false }), () => act({ kind: "sync" }), openDialog, destinations, pushTo));
          }}
          lastFetch={snapshot.lastFetched ? snapshot.lastFetched * 1000 : null}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
          teamOpen={props.teamOpen}
          onToggleTeam={props.onToggleTeam}
          forks={props.forks.shown ? { open: props.forks.open, onToggle: props.forks.onToggle } : null}
          onOpenMenu={(anchor) => menu.under(anchor, openMenu())}
          onSettings={() => openDialog({ kind: "repoSettings" })}
          onClose={() => props.closeTab(snapshot.path)}
        />
      )}
      {props.loadedAgain}
      <RepositoryBanners
        onCommitted={() => props.draft.setDraft(EMPTY_DRAFT)}
        since={sinceHere.since}
        goTo={goTo}
        dismissSince={sinceHere.dismiss}
        snapshot={snapshot}
        repo={repo}
        actions={actions}
        selection={selection}
        highlight={highlight}
        search={search}
        missing={props.missing}
        selectCommits={(ids) => {
          // The selection's panel, with its Cherry-pick button, in the comparison's place.
          if (comparing.request) comparing.compare(null);
          selection.selectAll(ids);
        }}
        settings={settings}
        lfsHealth={props.lfsHealth}
        lockRelease={props.lockRelease}
        submodules={props.submodules}
        alwaysUpdateSubmodules={
          preferences.submoduleUpdates === "ask"
            ? () => {
                preferences.setSubmoduleUpdates("always");
                if (props.submodules.notice) props.submodules.update(props.submodules.notice.paths);
              }
            : null
        }
        alwaysReleaseLocks={() => {
          preferences.setReleaseLocks("always");
          props.lockRelease.release();
        }}
        showWholeHistory={() => preferences.setFirstParentOnly(false)}
        openDialog={openDialog}
        onCarryOn={carryOn}
        onFixConflicts={
          views.shownDiff?.conflict
            ? null
            : () => {
                // Simple mode has nowhere to fix them.
                preferences.setSimpleMode(false);
                views.fixConflicts();
              }
        }
      />
      {preferences.simpleMode ? (
        <SimpleView
          snapshot={snapshot}
          ahead={counts.ahead}
          behind={counts.behind}
          running={running}
          act={act}
          locks={lfs}
          checks={props.checks}
          localBranches={[...counts.localBranches].sort()}
          draft={props.draft.draft}
          setDraft={props.draft.setDraft}
          openDialog={openDialog}
          onFullView={() => preferences.setSimpleMode(false)}
          overlaps={props.overlaps}
        />
      ) : (
        <main className="workspace">
          {/* A search of everything lists what it found in the sidebar's place, as wide as it,
              so the history and the search box above it stay where they are. With no
              sidebar beside the history, the results go over it instead. */}
          {searchResults && sidebarShown && !strip.narrow ? (
            <>
              <div className="sidebar-frame search-results-frame" style={{ width: sidebarWidth }}>
                {searchResults}
              </div>
              <ResizeHandle className="panel-handle" {...panelResize("sidebar")} />
            </>
          ) : sidebarPanel.shown &&
            (strip.narrow ? (
              <>
                <SidebarStrip sections={stripSections} open={strip.open} onOpen={strip.toggle} />
                {strip.open && (
                  <div ref={strip.over} className="sidebar-over" style={{ width: sidebarWidth }}>
                    {sidebarPanel.content}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className={`sidebar-frame${sidebarPanel.closing ? " closing" : ""}`} style={{ width: sidebarWidth }}>
                  {sidebarPanel.content}
                </div>
                <ResizeHandle className="panel-handle" {...panelResize("sidebar")} />
              </>
            ))}
          {searchResults && !(sidebarShown && !strip.narrow) && (
            <div className="sidebar-over search-results-over" style={{ width: Math.max(sidebarWidth, 280), left: sidebarPanel.shown && strip.narrow ? undefined : 0 }}>
              {searchResults}
            </div>
          )}
          <div ref={centerPane} className="center-pane" data-tour="graph">
            <CommitList
              key={snapshot.path}
              viewButton={viewButton}
              onViewMenu={props.onToggleView}
              snapshot={snapshot}
              selectedId={selection.selectedId}
              selectedIds={selectedIds}
              picks={selection.picks}
              onSelect={select}
              matchIds={search.matchIds}
              focusIds={highlight.focusIds}
              leftOffId={sinceHere.since?.branches[0]?.was ?? null}
              dense={preferences.dense}
              columnWidths={preferences.columnWidths}
              onColumnWidths={preferences.setColumnWidths}
              columnOptions={preferences.columnOptions}
              daySeparators={preferences.daySeparators}
              prNumbers={preferences.prNumbers}
              onHeaderContextMenu={(x, y) =>
                menu.show(x, y, columnMenuItems(preferences.columnOptions, preferences.setColumnOptions, preferences.daySeparators, preferences.setDaySeparators))
              }
              previews={preferences.previews}
              loadDetails={props.details.load}
              initialPlace={props.place.initial}
              onPlaceChange={props.place.onScroll}
              onContextMenu={(commit, x, y) =>
                menu.show(x, y, selection.multi && selectedIds?.has(commit.id) ? selectionMenu(ctx, selectedCommits) : commitMenu(ctx, commit))
              }
              onShowChecks={setChecksOf}
              onPillActivate={(pill, commit) => checkout({ pill, commit })}
              onPillContextMenu={(pill, commit, x, y) => menu.show(x, y, pillMenu(ctx, pill, commit))}
              onMorePills={(pills, commit, x, y) =>
                menu.show(
                  x,
                  y,
                  pills.map((pill) => ({
                    label: pill.name,
                    icon: pill.kind === "tag" ? <TagIcon /> : pill.kind === "stash" ? <StashIcon /> : protectedName(pill, settings.protectedBranches, snapshot.remotes) ? <ShieldIcon /> : <BranchIcon />,
                    onSelect: () => menu.show(x, y, pillMenu(ctx, pill, commit)),
                  })),
                )
              }
              onPillFocus={(pill, commit) => highlight.highlightHistory(pill.name, commit.id)}
              onDropRef={(revision, commit, x, y, local, shift) => {
                // What a drop was set to do (from its menu, or Settings), unless Shift asks for every choice.
                const chosen = shift ? null : dropChoice(ctx, revision, commit, local, preferences.branchDrops);
                if (chosen) return chosen.onSelect();
                const items = dropMenu(ctx, revision, commit, local, { choice: preferences.branchDrops, set: preferences.setBranchDrops });
                if (items.length > 0) menu.show(x, y, items);
              }}
              sayDrop={(revision, commit, local) => dropChoice(ctx, revision, commit, local, preferences.branchDrops)?.label ?? null}
              onLoadMore={() => repo.load(snapshot.path, "more", snapshot.commits.length + PAGE_SIZE)}
              loadingMore={repo.busy?.kind === "more"}
              laneLabel={laneLabel}
              onLaneHover={hoverLane}
            />
            <ListOverlays
              snapshot={snapshot}
              onCarryOn={carryOn}
              busy={running !== null}
              views={views}
              highlight={highlight}
              run={run}
              hasCommit={(id) => byId.has(id)}
              select={select}
              notLoaded={notLoaded}
              openSettings={props.openSettings}
              locks={lfs.locks?.locks ?? null}
              overlaps={props.overlaps}
              teamOpen={props.teamOpen}
              onCloseTeam={props.onCloseTeam}
              forks={props.forks}
              request={props.request}
              onCloseRequest={props.onCloseRequest}
              onRequestDetails={(details) => requestKey && setRequestLoaded(details ? { key: requestKey, details } : null)}
              onRequestConversation={(conversation, onReplied) => requestKey && setRequestTalk(conversation ? { key: requestKey, conversation, onReplied } : null)}
              requestConversation={requestConversation}
              notify={(text) => props.notify({ text })}
              rewrite={rewrite}
              onShowRewrite={setRewrite}
              onCloseRewrite={() => setRewrite(null)}
              checksOf={checksOf}
              onShowChecks={setChecksOf}
              onCloseChecks={() => setChecksOf(null)}
            />
          </div>
          {detailsPanel.shown && (
            <>
              <ResizeHandle className="panel-handle" {...panelResize("details")} />
              <div
                className={`details-frame${changesShown ? " changes-frame" : ""}${detailsPanel.closing ? " closing" : ""}`}
                style={{ width: panelWidth, ["--panel-width" as string]: `${panelWidth}px` }}
              >
                {detailsPanel.content}
              </div>
            </>
          )}
        </main>
      )}
      {activityOpen && (
        <ActivityPanel
          entries={activityHere}
          folder={snapshot.path}
          onClear={props.activity.clear}
          onClose={() => setActivityOpen(false)}
          history={props.history.entries}
          canUndo={(entry) => undoState(entry, snapshot)}
          onUndo={(entry) => {
            if (!entry.undo) return;
            void act(entry.undo, { confirmed: true }).then((done) => done && props.history.markUndone(snapshot.path, entry.id));
          }}
          onClearHistory={() => props.history.clear(snapshot.path)}
          onStopRun={customCommands?.stop}
        />
      )}
      <StatusBar
        snapshot={snapshot}
        ahead={counts.ahead}
        behind={counts.behind}
        running={running === null ? null : (runningLabel ?? t("repositoryView.working"))}
        hiddenCount={settings.hiddenCount}
        soloing={settings.soloing}
        onShowAll={settings.showAllBranches}
        onFetch={canFetch && canChange ? () => act({ kind: "fetch" }) : null}
        activityOpen={activityOpen}
        activityFailed={Boolean(lastHere && !lastHere.success)}
        onToggleActivity={() => setActivityOpen(!activityOpen)}
        pulse={pulse?.path === snapshot.path ? pulse : null}
        teamOpen={props.teamOpen}
        onToggleTeam={props.onToggleTeam}
        onReveal={() => revealItemInDir(snapshot.path).catch((e) => repo.setError({ message: String(e) }))}
        pruneHint={settings.pruneHint}
        onPrune={canChange ? () => openDialog({ kind: "prune" }) : null}
        onDismissPruneHint={settings.dismissPruneHint}
        elsewhere={props.overlaps.length > 0 ? { count: props.overlaps.length, assets: props.overlaps.some((overlap) => overlap.unmergeable) } : null}
        onElsewhere={(anchor) => setElsewhereAt(elsewhereAt ? null : anchor)}
        account={
          <>
            <IdentityChip
              control={props.identity.control}
              identities={props.identity.list}
              account={props.account.control}
              onNew={props.identity.onNew}
              onManage={props.identity.onManage}
            />
            {!identitySaysAccount && <RepoAccountChip control={props.account.control} signedIn={props.account.signedIn} onSignInAnother={props.account.onSignInAnother} />}
          </>
        }
      />
      {props.dialog?.kind === "repoSettings" && (
        <RepoSettingsDialog
          name={snapshot.name}
          path={snapshot.path}
          automaticTracker={effectiveTracker(null, snapshot)}
          branches={repositoryBranches(snapshot)}
          protectedBranches={settings.protectedBranches}
          setProtectedBranches={settings.setProtectedBranches}
          run={(action) => act(action)}
          identity={props.identity}
          onCleanUpLfs={() => openDialog({ kind: "pruneLfs" })}
          onClose={() => openDialog(null)}
          section={props.dialog.section}
        />
      )}
      {props.viewOpen && (
        <ViewPanel
          anchor={viewButton}
          theme={theme}
          appearance={preferences.appearance}
          setAppearance={preferences.setAppearance}
          onTryTheme={tryTheme}
          onThemes={props.openThemes}
          columns={preferences.columnOptions}
          setColumns={preferences.setColumnOptions}
          dense={preferences.dense}
          setDense={preferences.setDense}
          daySeparators={preferences.daySeparators}
          setDaySeparators={preferences.setDaySeparators}
          sidebarOpen={sidebarOpen}
          setSidebarOpen={setSidebarOpen}
          onSettings={() => props.openSettings("Appearance")}
          onClose={props.onCloseView}
        />
      )}
      {elsewhereAt && props.overlaps.length > 0 && (
        <ElsewherePanel
          overlaps={props.overlaps}
          anchor={elsewhereAt}
          onClose={() => setElsewhereAt(null)}
          onShowCommit={goTo}
          onShowBranch={showBranch}
        />
      )}
      {tours.active && <TourOverlay tour={tours.active} onClose={tours.finish} onNever={tours.never} />}
      {tours.offer && !tours.active && (
        <TourOffer tour={tours.offer} onStart={() => tours.start(tours.offer!.id)} onLater={tours.dismissOffer} onNever={tours.never} />
      )}
      <RepositoryDialogs dialog={props.dialog} />
      {why && <CheckWhy repoPath={snapshot.path} forge={forgeOf(issueTracker.remote?.host)} check={why} openUrl={openInBrowser} notify={(text) => props.notify({ text })} onClose={() => setWhy(null)} />}
    </Contexts>
  );
}
