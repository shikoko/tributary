import { open as openFile } from "@tauri-apps/plugin-dialog";
import type { Action, CommitRow, InstalledApp, RepoSnapshot } from "../api";
import { WORKTREE_ID } from "../api";
import { BranchIcon, BroomIcon, CheckIcon, CloneIcon, CloseIcon, CodeIcon, CommitIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, FetchIcon, FileHistoryIcon, FolderIcon, GearIcon, HistoryIcon, IgnoreIcon, InfoIcon, KeyboardIcon, LockIcon, NewRepoIcon, NotesIcon, PlusIcon, PullIcon, PullRequestIcon, PushIcon, RecoverIcon, RefreshIcon, SearchIcon, ShelfIcon, StashIcon, SyncIcon, TagIcon, TargetIcon, TerminalIcon, ViewIcon } from "../components/Icons";
import type { NativeMenu } from "../lib/nativeMenu";
import { isMac } from "../lib/platform";
import { newPullRequestUrl, openInBrowser, siteName, webRemote } from "../lib/weblinks";
import { splitRemoteBranch, type OpenDialog } from "../menus";
import { isSubmenu, type AppCommand, type MenuEntry } from "./appCommand";
import { REOPEN_TAB_KEYS } from "./tabMenu";
import type { Preferences } from "./usePreferences";

/** One menu of the menu bar. */
export interface AppMenuDefinition {
  label: string;
  entries: MenuEntry[];
}

/** What the menu bar needs from the app. */
export interface MenuBarContext {
  /** The open repository, if any. */
  snapshot: RepoSnapshot | null;
  /** Something is running, so the repository can't be changed now. */
  running: boolean;
  /** The checked-out commit, if it's loaded. */
  head: CommitRow | undefined;
  preferences: Preferences;
  /** Branches hidden from the graph (or, while soloing, shown). */
  hiddenCount: number;
  highlightingMine: boolean;
  /** The team activity view is open. */
  teamOpen: boolean;
  /** Your forks are open (they're only in the menu when Settings shows them). */
  forksOpen: boolean;
  /** A tab was closed lately, and can be opened again. */
  canReopenTab: boolean;
  /** Whether the repository uses Git LFS locking, and Git LFS at all. */
  usesLocks: boolean;
  usesLfs: boolean;
  /** Files stored with Git LFS that weren't downloaded. */
  lfsPointers: number;
  /** The editor and terminal to open the repository in, if any are installed. */
  openApps: { editor: InstalledApp | null; terminal: InstalledApp | null };
  do: {
    open: () => void;
    clone: () => void;
    create: () => void;
    settings: () => void;
    palette: () => void;
    shortcuts: () => void;
    zoom: (step: 1 | -1 | 0) => void;
    newTab: () => void;
    closeTab: (path: string) => void;
    reopenTab: () => void;
    search: () => void;
    showAllBranches: () => void;
    highlightMine: () => void;
    team: () => void;
    /** Your forks on GitHub; absent when Settings doesn't show them. */
    forks?: () => void;
    /** The View panel, under the View button at the end of the column headings. */
    viewOptions: () => void;
    resetLayout: () => void;
    refresh: () => void;
    act: (action: Action) => void;
    dialog: (dialog: OpenDialog) => void;
    select: (id: string) => void;
    history: (directory: boolean) => void;
    lockFiles: () => void;
    reveal: () => void;
    /** Open the repository in an editor or terminal. */
    openIn: (app: InstalledApp) => void;
    diagnostics: () => void;
    /** Opens the licences of the software Tributary is made with. */
    notices: () => void;
    tours: () => void;
    /** The About window, which also checks for updates. */
    about: () => void;
  };
}

/** The Settings… command: in the app menu on macOS, at the end of the File menu elsewhere. */
export function settingsCommand(ctx: MenuBarContext): AppCommand {
  return { id: "settings", label: "Settings…", icon: <GearIcon />, keys: "CmdOrCtrl+,", run: ctx.do.settings };
}

/** The tab closed last, back in its place: there with or without a repository open. */
export function reopenTabCommand(ctx: MenuBarContext): AppCommand {
  return { id: "reopen-tab", label: "Reopen Closed Tab", icon: <HistoryIcon />, keys: REOPEN_TAB_KEYS, enabled: ctx.canReopenTab, keywords: "restore undo close", run: ctx.do.reopenTab };
}

/** Open, clone or create a repository: there with or without one open. */
export function startCommands(ctx: MenuBarContext): AppCommand[] {
  return [
    { id: "open", label: "Open Repository…", icon: <FolderIcon />, keys: "CmdOrCtrl+O", run: ctx.do.open },
    { id: "clone", label: "Clone Repository…", icon: <CloneIcon />, run: ctx.do.clone },
    { id: "init", label: "New Repository…", icon: <NewRepoIcon />, run: ctx.do.create },
  ];
}

/** The command palette, the list of keyboard shortcuts, diagnostics for bug reports, and the licences. */
export function helpCommandsFor(ctx: MenuBarContext): AppCommand[] {
  return [
    { id: "palette", label: "Command Palette", icon: <SearchIcon />, keys: "CmdOrCtrl+K", run: ctx.do.palette },
    { id: "shortcuts", label: "Keyboard Shortcuts", icon: <KeyboardIcon />, run: ctx.do.shortcuts },
    { id: "tours", label: "Tours…", icon: <InfoIcon />, run: ctx.do.tours },
    { id: "diagnostics", label: "Copy Diagnostics…", icon: <CopyIcon />, run: ctx.do.diagnostics },
    { id: "notices", label: "Third-Party Licences…", icon: <NotesIcon />, run: ctx.do.notices },
  ];
}

/** About Tributary, which shows the version and checks for updates: at the end of Help, or in the app menu on macOS. */
export function aboutCommandsFor(ctx: MenuBarContext): AppCommand[] {
  return [{ id: "about", label: "About Tributary", icon: <InfoIcon />, keywords: "check for updates version", run: ctx.do.about }];
}

/** On macOS these are in the app menu instead. */
const IN_APP_MENU = new Set(["about"]);

/** File, View, Repository and Help, with every command and its shortcut. */
export function appMenus(ctx: MenuBarContext): AppMenuDefinition[] {
  const { snapshot, preferences } = ctx;
  const { previews, setPreviews, profilePictures, setProfilePictures, fetchMinutes, autoFetch, setAutoFetch } = preferences;
  const { zoom, sidebarOpen, setSidebarOpen, activityOpen, setActivityOpen } = preferences;
  const { firstParentOnly, setFirstParentOnly, daySeparators, setDaySeparators, dense, setDense, simpleMode, setSimpleMode } = preferences;
  const run = ctx.do;
  const fileCommands = startCommands(ctx);
  const settings = settingsCommand(ctx);
  const helpCommands = helpCommandsFor(ctx);
  const aboutCommands = aboutCommandsFor(ctx);
  const zoomCommands: AppCommand[] = [
    { id: "zoom-in", label: "Zoom In", keys: "CmdOrCtrl+=", run: () => run.zoom(1) },
    { id: "zoom-out", label: "Zoom Out", keys: "CmdOrCtrl+-", run: () => run.zoom(-1) },
    { id: "zoom-reset", label: `Actual Size (now ${Math.round(zoom * 100)}%)`, keys: "CmdOrCtrl+0", run: () => run.zoom(0) },
  ];
  const settingCommands: AppCommand[] = [
    { id: "previews", label: "Previews on Hover", checked: previews, run: () => setPreviews(!previews) },
    { id: "pictures", label: "Profile Pictures (GitHub, GitLab, Gravatar)", checked: profilePictures, run: () => setProfilePictures(!profilePictures) },
    { id: "auto-fetch", label: `Fetch Every ${fetchMinutes === 1 ? "Minute" : `${fetchMinutes} Minutes`}`, checked: autoFetch, run: () => setAutoFetch(!autoFetch) },
  ];

  /** The menu bar: on macOS the system's own, elsewhere one in the tab bar. */
  const menus = (): AppMenuDefinition[] => {
    if (!snapshot) {
      return [
        { label: "File", entries: [...fileCommands, reopenTabCommand(ctx), ...(isMac ? [] : ["-" as const, settings])] },
        { label: "View", entries: [...settingCommands, "-", ...zoomCommands] },
        { label: "Help", entries: [...helpCommands, "-", ...aboutCommands] },
      ];
    }
    const hasRemotes = snapshot.remotes.length > 0 && !snapshot.bare;
    const canChange = !snapshot.bare && !ctx.running;
    const remote = webRemote(snapshot);
    const prBranch = snapshot.headBranch && snapshot.upstream ? splitRemoteBranch(snapshot.upstream.name, snapshot.remotes).branch : null;
    const prUrl = remote && prBranch ? newPullRequestUrl(remote, prBranch) : null;
    const head = ctx.head;
    return [
      {
        label: "File",
        entries: [
          { id: "new-tab", label: "New Tab", keys: "CmdOrCtrl+T", icon: <PlusIcon />, run: run.newTab },
          reopenTabCommand(ctx),
          ...fileCommands,
          "-",
          { id: "close-tab", label: "Close Tab", keys: "CmdOrCtrl+W", icon: <CloseIcon />, run: () => run.closeTab(snapshot.path) },
          ...(isMac ? [] : ["-" as const, settings]),
        ],
      },
      {
        label: "View",
        entries: [
          { id: "simple-mode", label: "Simple Mode", checked: simpleMode, run: () => setSimpleMode(!simpleMode) },
          "-",
          { id: "search", label: "Search Commits", keys: "CmdOrCtrl+F", icon: <SearchIcon />, run: run.search },
          { id: "go-to-commit", label: "Go to Commit…", keys: "CmdOrCtrl+G", icon: <CommitIcon />, keywords: "jump sha hash tag date day", run: () => run.dialog({ kind: "goToCommit" }) },
          helpCommands[0],
          "-",
          { id: "sidebar", label: "Branches Sidebar", keys: "CmdOrCtrl+B", checked: sidebarOpen, run: () => setSidebarOpen(!sidebarOpen) },
          { id: "activity", label: "Activity", keys: "CmdOrCtrl+Shift+L", checked: activityOpen, run: () => setActivityOpen(!activityOpen) },
          "-",
          { id: "first-parent", label: `Only ${snapshot.headBranch ?? "HEAD"}'s Own History`, checked: firstParentOnly, run: () => setFirstParentOnly(!firstParentOnly) },
          { id: "show-all", label: "Show All Branches", enabled: ctx.hiddenCount > 0, run: run.showAllBranches },
          { id: "mine", label: "Highlight My Commits", checked: ctx.highlightingMine, enabled: Boolean(snapshot.user), run: run.highlightMine },
          { id: "team", label: "Team Activity", keys: "CmdOrCtrl+Shift+T", checked: ctx.teamOpen, run: run.team },
          ...(run.forks ? [{ id: "forks", label: "Your Forks", checked: ctx.forksOpen, keywords: "fork sync upstream original github", run: run.forks }] : []),
          "-",
          { id: "view-options", label: "View Options…", keys: "CmdOrCtrl+Shift+O", icon: <ViewIcon />, keywords: "theme accent graph columns rows appearance look", run: run.viewOptions },
          { id: "day-separators", label: "Day Separators", checked: daySeparators, run: () => setDaySeparators(!daySeparators) },
          { id: "dense", label: "Compact Rows", checked: dense, run: () => setDense(!dense) },
          ...settingCommands.slice(0, 2),
          "-",
          ...zoomCommands,
          "-",
          { id: "reset-layout", label: "Reset Column and Panel Sizes", run: run.resetLayout },
        ],
      },
      {
        label: "Repository",
        entries: [
          { id: "refresh", label: "Refresh", keys: "CmdOrCtrl+R", icon: <RefreshIcon />, run: run.refresh },
          { id: "fetch", label: "Fetch", icon: <FetchIcon />, enabled: hasRemotes && canChange, run: () => run.act({ kind: "fetch" }) },
          { id: "pull", label: "Pull", icon: <PullIcon />, enabled: hasRemotes && canChange && Boolean(snapshot.upstream), run: () => run.act({ kind: "pull" }) },
          { id: "push", label: "Push", icon: <PushIcon />, enabled: hasRemotes && canChange && Boolean(snapshot.headBranch), run: () => run.act({ kind: "push", force: false }) },
          { id: "sync", label: "Sync (Pull, Then Push)", icon: <SyncIcon />, keywords: "pull push both diverged", enabled: hasRemotes && canChange && Boolean(snapshot.upstream), run: () => run.act({ kind: "sync" }) },
          { id: "push-tags", label: "Push Tags…", icon: <TagIcon />, keywords: "tags release", enabled: hasRemotes && canChange, run: () => run.dialog({ kind: "pushTags" }) },
          { id: "push-branches", label: "Push Branches…", icon: <BranchIcon />, keywords: "all branches several publish", enabled: hasRemotes && canChange, run: () => run.dialog({ kind: "pushBranches" }) },
          { id: "force-push", label: "Force Push…", icon: <PushIcon />, danger: true, enabled: hasRemotes && canChange && Boolean(snapshot.headBranch), run: () => run.dialog({ kind: "forcePush" }) },
          "-",
          { id: "commit", label: "Commit…", icon: <PlusIcon />, enabled: Boolean(snapshot.worktree) && canChange, run: () => run.select(WORKTREE_ID) },
          { id: "stash", label: "Stash Changes…", icon: <StashIcon />, enabled: Boolean(snapshot.worktree) && canChange, run: () => run.dialog({ kind: "stash" }) },
          { id: "shelves", label: "Shelves…", icon: <ShelfIcon />, run: () => run.dialog({ kind: "shelves" }) },
          { id: "local-history", label: "Local History…", icon: <HistoryIcon />, run: () => run.dialog({ kind: "localHistory" }) },
          "-",
          {
            id: "branches-menu",
            label: "Branches",
            icon: <BranchIcon />,
            entries: [
              { id: "new-branch", label: "New Branch…", icon: <BranchIcon />, enabled: Boolean(head) && canChange, run: () => head && run.dialog({ kind: "newBranch", target: head }) },
              { id: "new-tag", label: "New Tag…", icon: <TagIcon />, enabled: Boolean(head) && canChange, run: () => head && run.dialog({ kind: "tag", target: head }) },
              { id: "new-worktree", label: "New Worktree…", icon: <FolderIcon />, enabled: Boolean(head) && canChange, run: () => head && run.dialog({ kind: "newWorktree", start: head }) },
              ...(prUrl
                ? [{ id: "pull-request", label: remote?.host === "gitlab" ? "Create Merge Request…" : "Create Pull Request…", icon: <PullRequestIcon />, run: () => run.dialog({ kind: "createPullRequest", branch: prBranch!, local: snapshot.headBranch, url: prUrl }) }]
                : []),
              "-",
              { id: "prune", label: "Prune Branches…", icon: <BroomIcon />, enabled: canChange, run: () => run.dialog({ kind: "prune" }) },
              { id: "restore", label: "Restore Branch…", icon: <HistoryIcon />, enabled: canChange, run: () => run.dialog({ kind: "restore" }) },
            ],
          },
          {
            id: "history-menu",
            label: "History",
            icon: <FileHistoryIcon />,
            entries: [
              { id: "file-history", label: "File History…", icon: <FileHistoryIcon />, run: () => run.history(false) },
              { id: "folder-history", label: "Folder History…", icon: <FolderIcon />, run: () => run.history(true) },
              "-",
              { id: "recover", label: "Recover Commits…", icon: <RecoverIcon />, run: () => run.dialog({ kind: "recover" }) },
              {
                id: "bisect",
                label: "Find What Broke (Bisect)…",
                icon: <TargetIcon />,
                keywords: "bisect bug regression good bad",
                enabled: canChange && Boolean(snapshot.headCommit) && !snapshot.bisect && snapshot.paths.length === 0,
                run: () => run.dialog({ kind: "bisect" }),
              },
              {
                id: "apply-patch",
                label: "Apply Patch…",
                icon: <DownloadIcon />,
                enabled: canChange,
                run: async () => {
                  const file = await openFile({ multiple: false, directory: false, title: "Apply a patch", filters: [{ name: "Patch", extensions: ["patch", "diff", "mbox", "eml"] }] });
                  if (typeof file === "string") run.dialog({ kind: "applyPatch", file });
                },
              },
            ],
          },
          {
            id: "lfs-menu",
            label: "Git LFS",
            icon: <LockIcon />,
            entries: [
              ...(ctx.usesLocks ? [{ id: "lock-files", label: "Lock Files…", icon: <LockIcon />, enabled: canChange, run: run.lockFiles }] : []),
              ...(ctx.lfsPointers > 0
                ? [{ id: "download-lfs", label: "Download Git LFS Files", icon: <DownloadIcon />, enabled: canChange, run: () => run.act({ kind: "downloadLfsFiles" }) }]
                : []),
              ...(ctx.usesLocks || ctx.usesLfs
                ? [{ id: "prune-lfs", label: "Clean Up Git LFS Files…", icon: <BroomIcon />, enabled: canChange, run: () => run.dialog({ kind: "pruneLfs" }) }]
                : []),
            ],
          },
          {
            id: "tools-menu",
            label: "Tools",
            icon: <SearchIcon />,
            entries: [
              { id: "project-setup", label: "Check Project Setup…", icon: <CheckIcon />, run: () => run.dialog({ kind: "projectSetup" }) },
              { id: "repo-size", label: "What Makes It Big…", icon: <BroomIcon />, run: () => run.dialog({ kind: "repoSize" }) },
              {
                id: "ignore-reason",
                label: "Why Is a File Ignored…",
                icon: <IgnoreIcon />,
                run: () => run.dialog({ kind: "ignoreReason", file: null }),
              },
            ],
          },
          "-",
          {
            id: "open-menu",
            label: "Open",
            icon: <ExternalLinkIcon />,
            entries: [
              ...(remote ? [{ id: "open-web", label: `Open on ${siteName(remote)}`, icon: <ExternalLinkIcon />, run: () => openInBrowser(remote.url) }] : []),
              { id: "reveal", label: isMac ? "Show in Finder" : "Show in Explorer", icon: <FolderIcon />, run: run.reveal },
              ...(ctx.openApps.editor
                ? [{ id: "open-editor", label: `Open in ${ctx.openApps.editor.name}`, icon: <CodeIcon />, run: () => ctx.openApps.editor && run.openIn(ctx.openApps.editor) }]
                : []),
              ...(ctx.openApps.terminal
                ? [{ id: "open-terminal", label: `Open in ${ctx.openApps.terminal.name}`, icon: <TerminalIcon />, run: () => ctx.openApps.terminal && run.openIn(ctx.openApps.terminal) }]
                : []),
            ],
          },
          { id: "repo-settings", label: "Repository Settings…", icon: <GearIcon />, run: () => run.dialog({ kind: "repoSettings" }) },
          "-",
          settingCommands[2],
        ],
      },
      { label: "Help", entries: [...helpCommands, "-", ...aboutCommands] },
    ];
  };
  return menus();
}

/** The entries without those that go in the app menu, and without the separators left at the end. */
function withoutAppMenuCommands(entries: MenuEntry[]): MenuEntry[] {
  const kept = entries.filter((entry) => entry === "-" || isSubmenu(entry) || !IN_APP_MENU.has(entry.id));
  while (kept[kept.length - 1] === "-") kept.pop();
  return kept;
}

/** Menu entries as macOS menu items, submenus included (and left out when empty). */
function nativeItems(entries: MenuEntry[]): NativeMenu["items"] {
  const items: NativeMenu["items"] = [];
  let separated = false;
  for (const entry of entries) {
    if (entry === "-") {
      separated = items.length > 0;
      continue;
    }
    if (isSubmenu(entry)) {
      const inside = nativeItems(entry.entries);
      if (inside.length === 0) continue;
      items.push({ submenu: entry.label, items: inside, separated });
    } else {
      items.push({ id: entry.id, label: entry.label, accelerator: entry.keys, enabled: entry.enabled ?? true, checked: entry.checked, separated });
    }
    separated = false;
  }
  return items;
}

/** The menus as macOS shows them: the app menu first, Edit after File and Window before Help. */
export function nativeMenusFor(menus: AppMenuDefinition[]): NativeMenu[] {
  return [
    { label: "Tributary", items: [{ id: "about", label: "About Tributary" }, { system: "Separator" }, { id: "settings", label: "Settings…", accelerator: "CmdOrCtrl+," }, { system: "Separator" }, { system: "Services" }, { system: "Separator" }, { system: "Hide" }, { system: "HideOthers" }, { system: "ShowAll" }, { system: "Separator" }, { system: "Quit" }] },
    ...menus.flatMap((m, index): NativeMenu[] => {
      const menu = { label: m.label, items: nativeItems(withoutAppMenuCommands(m.entries)) };
      if (index === 0) {
        return [menu, { label: "Edit", items: [{ system: "Undo" }, { system: "Redo" }, { system: "Separator" }, { system: "Cut" }, { system: "Copy" }, { system: "Paste" }, { system: "SelectAll" }] }];
      }
      if (m.label === "Help") return [{ label: "Window", items: [{ system: "Minimize" }, { system: "Maximize" }, { system: "Fullscreen" }] }, menu];
      return [menu];
    }),
  ];
}
