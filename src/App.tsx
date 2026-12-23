import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { forgetAvatars, setAsideBranches, WORKTREE_ID, type Action, type RepoSnapshot } from "./api";
import { useLfsLocks } from "./lib/locks";
import { labelledRows } from "./lib/refs";
import { usePullRequestNews } from "./app/usePullRequestNews";
import { useSpeedOffer } from "./app/useSpeedOffer";
import { usePanels } from "./app/usePanels";
import { asksForRequests, makeLookup, PullRequestsContext, requestNoun, requestNumber, usePullRequests } from "./lib/pullRequests";
import { BisectMarksContext, bisectMarks } from "./lib/bisect";
import { PickedContext } from "./lib/picked";
import { branchTips, useMissing } from "./app/useMissing";
import { EditingMarksContext, editingMarks } from "./lib/editingMarks";
import { CiStatesContext, useCiStates } from "./lib/ciStates";
import { useUpdates } from "./lib/updates";
import type { OpenDialog } from "./menus";
import { ProfilePictures } from "./components/Avatar";
import { TabBar } from "./components/TabBar";
import { WorkspaceSwitcher } from "./components/WorkspaceSwitcher";
import { GitPrompts } from "./components/GitPromptDialog";
import { LinkPreview } from "./components/LinkPreview";
import type { ToastMessage } from "./components/Toast";
import { AppOverlays } from "./app/AppOverlays";
import { chooseFilesToLock } from "./app/lockPicker";
import { RepositoryView } from "./app/RepositoryView";
import { StartView } from "./app/StartView";
import { openSignIn, useAccounts } from "./app/useAccounts";
import { useUpdateNotice } from "./app/useUpdateNotice";
import { useViewFade } from "./app/useViewFade";
import { useGitInstall } from "./app/useGitInstall";
import { GitNeededBanner, WslGitNeededBanner } from "./components/GitNeeded";
import { busyTabs, useActions } from "./app/useActions";
import { useBranchCounts } from "./app/useBranchCounts";
import { useChangedElsewhere } from "./app/useChangedElsewhere";
import { useSubmodules } from "./app/useSubmodules";
import { useCommitDetails } from "./app/useCommitDetails";
import { useDraft } from "./app/useDraft";
import { useAutoLock, useFileChecks } from "./app/useFileChecks";
import { useHighlight } from "./app/useHighlight";
import { useLfsHealth } from "./app/useLfsHealth";
import { useLockRelease } from "./app/useLockRelease";
import { useContextMenu } from "./app/useMenus";
import { useAppCommands } from "./app/useAppCommands";
import { useBackgroundWork } from "./app/useBackgroundWork";
import { UpdatePill } from "./components/UpdatePill";
import { useOverlays } from "./app/useOverlays";
import { usePlace } from "./app/usePlace";
import { usePreferences } from "./app/usePreferences";
import { useTaskbarProgress } from "./app/useTaskbarProgress";
import { useActionHistory } from "./app/useActionHistory";
import { ThemeContext, useAppearance } from "./app/useAppearance";
import { BranchSyncContext } from "./lib/branchSync";
import { useRepository } from "./app/useRepository";
import { useRepositorySettings } from "./app/useRepositorySettings";
import { useRepoAccount } from "./app/useRepoAccount";
import { useIdentities, useRepoIdentity } from "./app/useIdentities";
import { CUSTOM_COMMANDS_SECTION, IDENTITIES_SECTION } from "./app/settingsSections";
import { CustomCommandsContext, useCustomCommands } from "./app/useCustomCommands";
import { commandRepository } from "./menus/customCommandItems";
import { siteName, webRemote } from "./lib/weblinks";
import type { IdentityEdit } from "./app/AppOverlays";
import { blankIdentity } from "./lib/identities";
import { useLoadedAgain } from "./app/useLoadedAgain";
import { useSearch } from "./app/useSearch";
import { useSelection } from "./app/useSelection";
import { useSharedThemes } from "./app/useSharedThemes";
import { useTabs } from "./app/useTabs";
import { useWorkspaces } from "./app/useWorkspaces";
import { useWorktrees } from "./app/useWorktrees";
import { useZoom } from "./app/window";
import { t } from "./i18n";

/**
 * Tributary's window: the tabs, the open repository (or the start screen), and what opens
 * over them. The state lives in hooks (src/app/use*.ts), the screens in components; this
 * connects them.
 */
export default function App() {
  const preferences = usePreferences();
  const { tabs, setTabs, setActiveTab, firstParentOnly } = preferences;
  const updates = useUpdates(preferences.autoUpdate, preferences.betaUpdates);
  const theme = useAppearance(preferences.appearance);
  const overlays = useOverlays();
  const openSettings = (section?: string) => {
    setSettingsSection(section);
    overlays.show("settings");
  };
  const menu = useContextMenu();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const notify = useCallback((text: string) => setToast({ text }), []);
  // Stable, so the message's timer doesn't start over when the app re-renders.
  const hideToast = useCallback(() => setToast(null), []);
  const showOverlay = overlays.show;
  const sharedThemes = useSharedThemes(useCallback(() => showOverlay("themes"), [showOverlay]), setToast);
  const loadedAgain = useLoadedAgain(() => showOverlay("diagnostics"));
  /** The repository dialog that's open (the clone dialog shows on the start screen too). */
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const { teamOpen, closeTeam, toggleTeam, forksOpen, closeForks, toggleForks, showForks, viewOpen, closeView, toggleView, shownRequest, showRequest, closeRequest } = usePanels(preferences.forksShown);
  /** The Settings section to open at (like "Diff and merge"), or the first. */
  const [settingsSection, setSettingsSection] = useState<string | undefined>(undefined);

  // The open repository. Opening one starts fresh, back where you were in it.
  // A file's history shown on its own loads only its commits (set from the highlight, below),
  // and a search's matches shown on their own only them (from the search).
  const onlyPaths = useRef<string[]>([]);
  const onlyIds = useRef<string[]>([]);
  const repo = useRepository({
    setTabs,
    setActiveTab,
    firstParentOnly,
    onlyPaths,
    onlyIds,
    events: {
      shown: (next, mode) => selection.keep(next, mode),
      opened: (next, place, link) => {
        details.reset();
        search.clear();
        highlight.clear();
        missing.close();
        draft.restore(next.path, link);
        location.restore(place);
        if (place?.selectedId && next.commits.some((commit) => commit.id === place.selectedId)) selection.setSelectedId(place.selectedId);
      },
      closed: () => {
        selection.clear();
        search.clear();
        highlight.clear();
        missing.close();
      },
      notify,
    },
  });
  const { snapshot } = repo;
  const repoPath = snapshot?.path ?? null;
  const selection = useSelection(snapshot?.commits);
  const location = usePlace(snapshot, selection.selectedId);
  const tabbing = useTabs({ tabs, setTabs, snapshot, load: repo.load, close: repo.close, rememberPlace: location.rememberPlace });
  // Named sets of tabs, one open at a time (src/lib/workspaces.ts). Its Fetch all and Pull
  // all act in the open repository the usual way, with `act` (set once it's made, below).
  const actRef = useRef<(action: Action) => Promise<unknown>>(async () => false);
  const workspaces = useWorkspaces({
    tabs,
    setTabs,
    openPath: repoPath,
    load: repo.load,
    close: repo.close,
    rememberPlace: location.rememberPlace,
    act: (action) => actRef.current(action),
    notify: setToast,
  });
  const [workspacesOpen, setWorkspacesOpen] = useState(false);
  // The commits a branch is missing, listed on their own from Compare: a search keeps to them.
  const tips = useMemo(() => branchTips(snapshot), [snapshot]);
  const missing = useMissing(repoPath, tips);
  // What's loaded on its own is the search's matches only when it isn't the missing commits.
  const searchOnly = snapshot && missing.onlyIds.length && snapshot.only.join("\n") === missing.onlyIds.join("\n") ? undefined : snapshot?.only;
  const search = useSearch(snapshot?.commits, selection.select, selection.selectedIndex, snapshot?.path ?? null, searchOnly, missing.within);
  // A search's matches on their own, or else the missing commits.
  const wantedOnly = search.onlyIds.length ? search.onlyIds : missing.onlyIds;
  onlyIds.current = wantedOnly;
  const highlight = useHighlight({
    repoPath,
    commits: snapshot?.commits,
    filtered: Boolean(snapshot?.paths.length),
    byId: selection.byId,
    indexById: selection.indexById,
    selectedIndex: selection.selectedIndex,
    select: selection.select,
    user: snapshot?.user ?? null,
    notify,
    whilePicking: repo.whilePicking,
  });
  onlyPaths.current = highlight.onlyPaths;
  const draft = useDraft(repoPath);
  const details = useCommitDetails(repoPath, snapshot?.commits);
  const settings = useRepositorySettings(snapshot, repo.refresh);
  const counts = useBranchCounts(snapshot, selection.byId);

  // Around the repository: Git LFS, GitHub, other working trees, changed files.
  const lfs = useLfsLocks(repoPath);
  const lfsHealth = useLfsHealth(snapshot);
  const worktrees = useWorktrees(snapshot);
  const overlaps = useChangedElsewhere(snapshot);
  const prs = usePullRequests(repoPath, asksForRequests(snapshot));
  const marks = useMemo(() => bisectMarks(snapshot?.bisect), [snapshot?.bisect]);
  const editing = useMemo(() => editingMarks(snapshot?.operation?.editing), [snapshot?.operation?.editing]);
  const prLookup = useMemo(() => makeLookup(prs.list, showRequest), [prs.list, showRequest]);
  const localBranches = useMemo(
    () => new Set((snapshot ? labelledRows(snapshot) : []).flatMap((commit) => commit.refs.filter((ref) => ref.kind === "branch").map((ref) => ref.name))),
    [snapshot],
  );
  // Profile pictures turned off: forget the ones kept on this computer.
  const picturesOn = preferences.profilePictures;
  const picturesWereOn = useRef(picturesOn);
  useEffect(() => {
    if (picturesWereOn.current && !picturesOn) forgetAvatars().catch(() => {});
    picturesWereOn.current = picturesOn;
  }, [picturesOn]);
  // A big repository without git's speed-ups: offered once.
  // Who's signed in: for the start screen's chips, the clone dialog's list and Settings.
  const accounts = useAccounts(!snapshot || overlays.open.settings || dialog?.kind === "clone", setToast);
  // The account the repository signs in as, when you have more than one on its site: switching it asks for its pull requests again.
  const repoAccount = useRepoAccount(snapshot?.path ?? null, accounts.known, setToast, () => prs.refresh(true));
  // Your identities, and the one the repository commits as: another may sign in as another account.
  const identities = useIdentities();
  const [identityEdit, setIdentityEdit] = useState<IdentityEdit | null>(null);
  const repoIdentity = useRepoIdentity(snapshot?.path ?? null, identities, setToast, () => {
    repoAccount.refresh();
    prs.refresh(true);
  });
  // Your own commands, in the menus and the palette: what they print goes to the Activity panel.
  const customCommands = useCustomCommands({
    notify: setToast,
    showActivity: () => preferences.setActivityOpen(true),
    openSettings: () => openSettings(CUSTOM_COMMANDS_SECTION),
  });
  // A new identity from what the repository commits as now, its account there included.
  const newIdentityHere = () => {
    const repo = repoIdentity.repo;
    const site = repoAccount.account;
    const account = site?.user ? accounts.known.find((one) => one.host.toLowerCase() === site.host.toLowerCase() && one.user.toLowerCase() === site.user!.toLowerCase()) : undefined;
    setIdentityEdit({
      identity: {
        ...blankIdentity(),
        name: repo?.name ?? "",
        email: repo?.email ?? "",
        sshKey: repo?.sshKey ? `${repo.sshKey}.pub` : null,
        accounts: account ? [account] : [],
      },
      isNew: true,
      repoName: snapshot?.name ?? null,
    });
  };
  useSpeedOffer(snapshot, setToast, () => setDialog({ kind: "repoSettings", section: "Speed" }));
  usePullRequestNews({
    repoPath,
    repoName: snapshot?.name ?? "",
    list: prs.list,
    localBranches,
    notices: preferences.requestNotices,
    notify: setToast,
    open: showRequest,
  });
  // Another repository: its own pull requests.
  useEffect(() => closeRequest(), [repoPath, closeRequest]);
  const checks = useFileChecks(snapshot, preferences.largeFileMB);

  const history = useActionHistory(snapshot);
  const actions = useActions({
    snapshot,
    record: history.record,
    load: repo.load,
    loadChanges: repo.loadChanges,
    protectedHead: settings.protectedHead,
    openDialog: setDialog,
    setError: repo.setError,
    notify: setToast,
    blockFocusRefresh: repo.blockFocusRefresh,
    showChanges: () => selection.setSelectedId(WORKTREE_ID),
    after: (action: Action, remote: boolean, outcome) => {
      // Locks change when you lock or unlock, and may have changed on the server; a push
      // can open the way for a pull request, and a fetch can bring new ones.
      if (action.kind === "lockFiles" || action.kind === "unlockFiles") lfs.refresh(true);
      else if (remote) lfs.refresh();
      if (remote) prs.refresh(true);
      if (action.kind === "push" && outcome?.pushedFiles) lockRelease.pushedFiles(outcome.pushedFiles);
      submodules.ran(action);
      // A commit made in place of the one shown (with a new message): shown instead.
      if (outcome?.commit) selection.select(outcome.commit);
      // A fetch you asked for set aside branches the remote no longer has, with work found
      // nowhere else here: asked about now (a background fetch's wait for one you ask for).
      if (outcome && snapshot && ((action.kind === "fetch" && !action.background) || action.kind === "fetchLatest")) {
        const path = snapshot.path;
        setAsideBranches(path)
          .then((found) => {
            if (found.length > 0) setDialog((open) => open ?? { kind: "keepRemembered" });
          })
          .catch(() => {});
      }
    },
  });
  const { act, running } = actions;
  actRef.current = act;
  // The repository on screen's, or another's.
  useTaskbarProgress(actions.progress ?? [...actions.runs.values()].find((run) => run.progress?.visible)?.progress ?? null);
  const lockRelease = useLockRelease({ snapshot, locks: lfs.locks ? lfs.byPath : null, mode: preferences.releaseLocks, act });
  const submodules = useSubmodules({ snapshot, mode: preferences.submoduleUpdates, act });
  useAutoLock({
    enabled: preferences.autoLock,
    repoPath,
    checks,
    locks: lfs.locks ? lfs.byPath : null,
    busy: running !== null,
    lock: (paths) => act({ kind: "lockFiles", paths }),
  });
  const lockFiles = () =>
    repo.whilePicking(async () => {
      if (!repoPath) return;
      const { paths, outside } = await chooseFilesToLock(repoPath);
      if (outside > 0) repo.setError({ message: t("app.onlyFilesInsideThisRepositoryCan") });
      if (paths.length > 0) await act({ kind: "lockFiles", paths });
    });

  // A new version: said once it's ready to install (or if it couldn't be downloaded).
  const showUpdate = useCallback(() => showOverlay("update"), [showOverlay]);
  useUpdateNotice(updates, setToast, showUpdate);
  const { activity, dropping, fetchLatestNow, forkServers, tabNews } = useBackgroundWork({ snapshot, repoPath, preferences, firstParentOnly, dialog, setDialog, running, act, repo, selection, highlight, lfs, prs, workspaces, wantedOnly, setToast, showForks, openThemes: sharedThemes.openFiles });
  const zoomBy = useZoom(preferences.zoom, preferences.setZoom);

  // Each recent commit's CI, for the dots in the list.
  // When a pull request's checks change, its commit's dot is asked about again.
  const prChecks = useMemo(() => prs.list.map((pr) => `${pr.remote}/${pr.branch}:${pr.checks}`).join(","), [prs.list]);
  const ciStates = useCiStates(snapshot, prChecks);
  const { menuBar, commands, tabMenu } = useAppCommands({ snapshot, repoPath, tabs, preferences, running, act, repo, selection, search, missing, highlight, settings, counts, lfs, lfsHealth, checks, customCommands, tabbing, workspaces, overlays, menu, teamOpen, forksOpen, toggleTeam, toggleForks, toggleView, setDialog, setWorkspacesOpen, openSettings, lockFiles, zoomBy });

  // With more than one workspace, an empty one still shows the switcher to leave it.
  const showTabBar = Boolean(snapshot) || tabs.length > 0 || workspaces.state.list.length > 1 || menuBar.element !== undefined;
  useViewFade(snapshot ? `repository:${snapshot.path}` : "start");
  // Where git is: without it, almost nothing works, so it's said up front.
  const git = useGitInstall(repo.refresh);
  return (
    <ThemeContext.Provider value={theme}>
    <BranchSyncContext.Provider value={counts.aheadBehind}>
    <BisectMarksContext.Provider value={marks}>
      <PickedContext.Provider value={missing.picked}>
    <EditingMarksContext.Provider value={editing}>
    <CiStatesContext.Provider value={ciStates}>
    <ProfilePictures.Provider value={preferences.profilePictures ? repoPath : null}>
      <PullRequestsContext.Provider value={prLookup}>
      <CustomCommandsContext.Provider value={customCommands}>
        <div className="app">
          {showTabBar && (
            <TabBar
              tabs={tabs}
              activePath={repoPath}
              startTab={!snapshot && tabbing.startTab}
              onSelect={tabbing.switchTab}
              onClose={tabbing.closeTab}
              onMove={tabbing.moveTab}
              onCloseStart={tabbing.closeStartTab}
              onNew={tabbing.newTab}
              onContextMenu={tabMenu}
              menuBar={menuBar.element}
              switcher={<WorkspaceSwitcher workspaces={workspaces} tabs={tabs} openPath={repoPath} news={tabNews} open={workspacesOpen} setOpen={setWorkspacesOpen} />}
              extra={<UpdatePill updates={updates} onShow={() => overlays.show("update")} />}
              news={tabNews}
              busy={busyTabs(actions.runs)}
            />
          )}
          {snapshot &&
            git.missing &&
            // Inside WSL, the distribution's own git runs when it has one.
            (snapshot.wsl ? (
              !snapshot.wsl.git && <WslGitNeededBanner install={git} distro={snapshot.wsl.distro} checked={repo.refresh} />
            ) : (
              <GitNeededBanner install={git} />
            ))}
          {!snapshot && loadedAgain}
          {snapshot ? (
            <RepositoryView
              snapshot={snapshot}
              loadedAgain={loadedAgain}
              repo={repo}
              selection={selection}
              search={search}
              missing={missing}
              highlight={highlight}
              actions={actions}
              settings={settings}
              preferences={preferences}
              counts={counts}
              lfs={lfs}
              lfsHealth={lfsHealth}
              overlaps={overlaps}
              submodules={submodules}
              lockRelease={lockRelease}
              checks={checks}
              worktrees={worktrees}
              details={details}
              draft={draft}
              activity={activity}
              history={history}
              place={location}
              dialog={dialog}
              openDialog={setDialog}
              menu={menu}
              openTab={tabbing.switchTab}
              closeTab={tabbing.closeTab}
              lockFiles={lockFiles}
              openSettings={openSettings}
              openThemes={() => overlays.show("themes")}
              notify={setToast}
              teamOpen={teamOpen}
              onCloseTeam={closeTeam}
              onToggleTeam={toggleTeam}
              account={{
                control: repoAccount,
                signedIn: accounts.signedIn,
                onSignInAnother: () => repoAccount.account && openSignIn(accounts, overlays.show)(repoAccount.account.forge, repoAccount.account.host),
              }}
              identity={{
                control: repoIdentity,
                list: identities.list,
                onNew: newIdentityHere,
                onManage: () => openSettings(IDENTITIES_SECTION),
              }}
              forks={{
                shown: preferences.forksShown,
                open: forksOpen,
                onToggle: toggleForks,
                onClose: closeForks,
                auto: preferences.forksAuto,
                setAuto: preferences.setForksAuto,
                servers: forkServers,
                every: preferences.forksEvery,
                onSignIn: () => overlays.show("signIn"),
              }}
              viewOpen={viewOpen}
              onToggleView={toggleView}
              onCloseView={closeView}
              request={shownRequest}
              onShowRequest={showRequest}
              onCloseRequest={closeRequest}
              onRequestCreated={(pr) => {
                setDialog(null);
                prs.refresh(true);
                const what = requestNoun(pr.forge);
                setToast({ text: t("app.openedWhatRequestnumber", { what, requestNumber: requestNumber(pr) }), action: { label: t("common.show"), onClick: () => showRequest(pr) } });
              }}
            />
          ) : (
            <StartView
              repo={repo}
              tabBar={showTabBar}
              onClone={() => setDialog({ kind: "clone" })}
              accounts={accounts}
              onSignIn={openSignIn(accounts, overlays.show)}
              git={git}
            />
          )}
          <AppOverlays
            overlays={overlays}
            menu={menu}
            commands={commands}
            preferences={preferences}
            onFetchLatestNow={fetchLatestNow}
            updates={updates}
            repoPath={repoPath}
            settingsSection={settingsSection}
            cloning={dialog?.kind === "clone"}
            onCloneCancel={() => setDialog(null)}
            onCloned={(path) => {
              setDialog(null);
              location.rememberPlace();
              repo.load(path, "open");
            }}
            onSignedIn={() => prs.refresh(true)}
            accounts={accounts}
            identities={identities}
            identityEdit={identityEdit}
            onEditIdentity={setIdentityEdit}
            onUseIdentity={(identity) => void repoIdentity.use(identity)}
            customCommands={customCommands}
            commandRepository={snapshot ? commandRepository(snapshot) : null}
            commandSite={snapshot ? siteOf(snapshot) : "GitHub"}
            sharedThemes={sharedThemes}
            toast={toast}
            notify={setToast}
            hideToast={hideToast}
            dropping={dropping}
          />
          {/* What git asks for something someone started (a passphrase): over everything. */}
          <GitPrompts />
          {/* With a repository open, its status bar says where a link goes. */}
          {!snapshot && <LinkPreview />}
        </div>
      </CustomCommandsContext.Provider>
      </PullRequestsContext.Provider>
    </ProfilePictures.Provider>
    </CiStatesContext.Provider>
    </EditingMarksContext.Provider>
      </PickedContext.Provider>
    </BisectMarksContext.Provider>
    </BranchSyncContext.Provider>
    </ThemeContext.Provider>
  );
}

/** The website a repository is on, like "GitHub" (GitHub when it isn't on one). */
function siteOf(snapshot: RepoSnapshot): string {
  const remote = webRemote(snapshot);
  return remote ? siteName(remote) : "GitHub";
}
