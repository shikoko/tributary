// Everything someone can run from the app's menus (in the macOS menu bar, or in the tab bar
// elsewhere), its keyboard shortcuts and its command palette, with or without a repository open.
// Called by App, with what it has made.
import { useEffect, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { openInApp, type FileChecks, type RepoSnapshot } from "../api";
import { useOpenApps } from "../lib/apps";
import type { useLfsLocks } from "../lib/locks";
import type { OpenDialog } from "../menus";
import { WorkspacesIcon } from "../components/Icons";
import { workspaceKeys } from "../components/WorkspaceSwitcher";
import { DEFAULT_COLUMNS } from "../components/CommitList";
import { commandRepository } from "../menus/customCommandItems";
import { t } from "../i18n";
import { shortcutLabel } from "./appCommand";
import { aboutCommandsFor, appMenus, helpCommandsFor, reopenTabCommand, settingsCommand, startCommands, type MenuBarContext } from "./appMenus";
import { paletteCommands } from "./paletteCommands";
import { tabMenuItems } from "./tabMenu";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";
import { useMenuBar, type ContextMenuState } from "./useMenus";
import { useNativeMenu } from "./useNativeMenu";
import type { useCustomCommands } from "./useCustomCommands";
import type { useTabs } from "./useTabs";
import type { useWorkspaces } from "./useWorkspaces";
import type { useZoom } from "./window";
import type { Actions } from "./useActions";
import type { BranchCounts } from "./useBranchCounts";
import type { Highlight } from "./useHighlight";
import type { LfsHealthState } from "./useLfsHealth";
import type { Missing } from "./useMissing";
import type { Overlays } from "./useOverlays";
import type { Preferences } from "./usePreferences";
import type { Repository } from "./useRepository";
import type { RepositorySettings } from "./useRepositorySettings";
import type { Search } from "./useSearch";
import type { Selection } from "./useSelection";

/** What App has made that the menus, the shortcuts and the palette act on. */
interface Parts {
  snapshot: RepoSnapshot | null;
  repoPath: string | null;
  tabs: Preferences["tabs"];
  preferences: Preferences;
  running: Actions["running"];
  act: Actions["act"];
  repo: Repository;
  selection: Selection;
  search: Search;
  missing: Missing;
  highlight: Highlight;
  settings: RepositorySettings;
  counts: BranchCounts;
  lfs: ReturnType<typeof useLfsLocks>;
  lfsHealth: LfsHealthState;
  checks: FileChecks | null;
  customCommands: ReturnType<typeof useCustomCommands>;
  tabbing: ReturnType<typeof useTabs>;
  workspaces: ReturnType<typeof useWorkspaces>;
  overlays: Overlays;
  menu: ContextMenuState;
  /** Team activity and your forks, over the commit list: whether they're open, and opening or closing them. */
  teamOpen: boolean;
  forksOpen: boolean;
  toggleTeam: () => void;
  toggleForks: () => void;
  /** The View panel, under the column headings. */
  toggleView: () => void;
  setDialog: (dialog: OpenDialog) => void;
  setWorkspacesOpen: (open: boolean) => void;
  /** Open Settings, at a section (like "Diff and merge"). */
  openSettings: (section?: string) => void;
  /** Choose files to lock with Git LFS. */
  lockFiles: () => void;
  zoomBy: ReturnType<typeof useZoom>;
}

/**
 * The menus, the menu bar in the tab bar (where it isn't macOS's own), the palette's commands
 * and a tab's menu.
 */
export function useAppCommands({ snapshot, repoPath, tabs, preferences, running, act, repo, selection, search, missing, highlight, settings, counts, lfs, lfsHealth, checks, customCommands, tabbing, workspaces, overlays, menu, teamOpen, forksOpen, toggleTeam, toggleForks, toggleView, setDialog, setWorkspacesOpen, openSettings, lockFiles, zoomBy }: Parts) {
  // A tab's "Repository Settings…": once that tab's repository is open.
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  useEffect(() => {
    if (settingsFor && snapshot?.path === settingsFor) {
      setSettingsFor(null);
      setDialog({ kind: "repoSettings" });
    }
  }, [settingsFor, snapshot?.path, setDialog]);
  // Under the tab, joined to it, as the menus of the other things in the tab bar are.
  const tabMenu = (path: string, element: HTMLElement) =>
    menu.under(
      element,
      tabMenuItems({
        path,
        count: tabs.length,
        index: tabs.findIndex((tab) => tab.path === path),
        settings: () => {
          setSettingsFor(path);
          tabbing.switchTab(path);
        },
        reveal: () => revealItemInDir(path).catch((e) => repo.setError({ message: String(e) })),
        close: () => tabbing.closeTab(path),
        closeOthers: () => tabbing.closeOthers(path),
        moveLeft: () => tabbing.nudgeTab(path, -1),
        moveRight: () => tabbing.nudgeTab(path, 1),
        reopen: tabbing.canReopen ? tabbing.reopenTab : null,
        workspaces: workspaces.state.list
          .filter((each) => each.id !== workspaces.state.current)
          .map((each) => ({ name: each.name, onSelect: () => workspaces.moveTabTo(path, each.id) })),
      }),
      240,
      "left",
    );
  // The editor and terminal "Open in …" uses.
  const openApps = useOpenApps();
  // The menus: in the macOS menu bar, or in the tab bar elsewhere.
  const menuBarContext: MenuBarContext = {
    snapshot,
    running: running !== null,
    head: snapshot?.headCommit ? selection.byId.get(snapshot.headCommit) : undefined,
    preferences,
    hiddenCount: settings.hiddenCount,
    highlightingMine: highlight.highlightingMine,
    teamOpen,
    forksOpen,
    canReopenTab: tabbing.canReopen,
    usesLocks: Boolean(lfs.locks),
    usesLfs: Boolean(checks?.usesLfs),
    lfsPointers: lfsHealth.health?.pointers ?? 0,
    openApps,
    do: {
      open: repo.pick,
      clone: () => setDialog({ kind: "clone" }),
      create: repo.create,
      settings: () => openSettings(),
      palette: () => overlays.show("palette"),
      shortcuts: () => overlays.show("shortcuts"),
      zoom: zoomBy,
      newTab: tabbing.newTab,
      closeTab: tabbing.closeTab,
      reopenTab: tabbing.reopenTab,
      search: search.focus,
      showAllBranches: settings.showAllBranches,
      highlightMine: highlight.highlightMine,
      team: toggleTeam,
      forks: preferences.forksShown ? toggleForks : undefined,
      viewOptions: toggleView,
      resetLayout: () => {
        preferences.setColumnWidths({ refs: null, graph: null });
        preferences.setColumnOptions(DEFAULT_COLUMNS);
        preferences.setSidebarWidth(220);
        preferences.setDetailsWidth(380);
      },
      refresh: repo.refresh,
      act: (action) => act(action),
      dialog: setDialog,
      select: selection.select,
      history: highlight.pickHistory,
      lockFiles,
      reveal: () => repoPath && revealItemInDir(repoPath).catch((e) => repo.setError({ message: String(e) })),
      openIn: (app) => repoPath && openInApp(app.id, repoPath).catch((e) => repo.setError({ message: String(e) })),
      diagnostics: () => overlays.show("diagnostics"),
      themes: () => overlays.show("themes"),
      tours: () => overlays.show("tours"),
      notices: () => overlays.show("licences"),
      about: () => overlays.show("about"),
    },
  };
  const menus = appMenus(menuBarContext);
  useNativeMenu(menus, { settings: () => openSettings() });
  const menuBar = useMenuBar(menus, menu.setMenu);

  useKeyboardShortcuts({
    togglePalette: () => overlays.toggle("palette"),
    openSettings: () => openSettings(),
    open: repo.pick,
    newTab: tabbing.newTab,
    closeTab: tabbing.closeCurrent,
    reopenTab: tabbing.reopenTab,
    showTab: (index) => tabs[index] && tabbing.switchTab(tabs[index].path),
    showWorkspace: (index) => workspaces.state.list[index] && workspaces.switchWorkspace(workspaces.state.list[index].id),
    cycleTab: tabbing.cycle,
    moveTab: (step) => snapshot && tabbing.nudgeTab(snapshot.path, step),
    refresh: repo.refresh,
    focusSearch: search.focus,
    goToCommit: () => snapshot && setDialog({ kind: "goToCommit" }),
    toggleSidebar: () => preferences.setSidebarOpen((open) => !open),
    toggleActivity: () => preferences.setActivityOpen((open) => !open),
    toggleTeam,
    toggleView: () => snapshot && toggleView(),
    zoom: zoomBy,
    showShortcuts: () => overlays.show("shortcuts"),
    openMenuBar: menuBar.openFirst,
    // Stop highlighting first, then drop a multiple selection, then close the details.
    // A file's history, a search, then the selection, as their bars' Close (Esc) say.
    escape: () =>
      highlight.focus ? highlight.clear() : search.query.trim() ? search.clear() : missing.request && !selection.multi ? missing.close() : selection.clearStep(),
  });

  /** The command palette: everything, with a repository open; otherwise opening one. */
  const workspaceCommands = [
    { id: "workspaces", label: t("app.workspaces"), keywords: t("app.repositoriesOverviewGroupProjectsFetch"), icon: <WorkspacesIcon />, run: () => setWorkspacesOpen(true) },
    ...workspaces.state.list.flatMap((each, index) => {
      if (each.id === workspaces.state.current) return [];
      const keys = workspaceKeys(index);
      return [{ id: `workspace:${each.id}`, label: t("app.switchToEachname", { eachName: each.name }), group: t("app.workspace"), shortcut: keys && shortcutLabel(keys), run: () => workspaces.switchWorkspace(each.id) }];
    }),
  ];
  const commands = () =>
    [...(snapshot
      ? paletteCommands({
          menus,
          snapshot,
          tabs,
          canChange: !snapshot.bare && running === null,
          localBranches: counts.localBranches,
          branchLabel: snapshot.headBranch ?? "HEAD",
          focused: highlight.focus !== null,
          preferences,
          run: (action, options) => act(action, options),
          switchTab: tabbing.switchTab,
          setFocus: highlight.setFocus,
          setHidden: settings.setHidden,
          openSettings: () => openSettings(),
          highlightMine: highlight.highlightMine,
          customCommands: {
            list: customCommands.list,
            pick: (command) => void customCommands.pick(command, { kind: "head" }, commandRepository(snapshot)),
            add: () => customCommands.edit(null, "palette"),
            manage: customCommands.openSettings,
          },
        })
      : [...startCommands(menuBarContext), ...(tabbing.canReopen ? [reopenTabCommand(menuBarContext)] : []), settingsCommand(menuBarContext), ...helpCommandsFor(menuBarContext), ...aboutCommandsFor(menuBarContext)].map((c) => ({
          id: c.id,
          label: c.label,
          keywords: c.keywords,
          icon: c.icon,
          shortcut: c.keys && shortcutLabel(c.keys),
          run: c.run,
        }))),
    ...workspaceCommands,
  ];
  return { menus, menuBar, commands, tabMenu };
}
