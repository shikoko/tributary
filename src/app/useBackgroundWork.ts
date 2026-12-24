// What goes on without being asked, while the app is open: changes made elsewhere picked up
// (the window coming back, the repository changing on disk), what's dropped on the window, folders
// opened from Explorer, local history, the scheduled and background fetches, forks synced, and
// the history loaded again when what's wanted of it changes. Called by App, with what it has made.
import { useEffect, useRef } from "react";
import type { RepoSnapshot } from "../api";
import { isPatchFile } from "../lib/patches";
import { isThemeFile } from "../lib/themes/text";
import type { useLfsLocks } from "../lib/locks";
import type { usePullRequests } from "../lib/pullRequests";
import type { OpenDialog } from "../menus";
import type { ToastMessage } from "../components/Toast";
import { FOCUS_REFRESH_INTERVAL } from "./constants";
import { useLeftOpen } from "./useLeftOpen";
import { useBackgroundFetch } from "./useBackgroundFetch";
import { useLocalHistory } from "./useLocalHistory";
import { useScheduledFetch } from "./useScheduledFetch";
import { useForkServers, useForkSync } from "./useForkSync";
import { useActivityLog, useDrop, useOpenFolder, useWindowFocus } from "./useWindowEvents";
import { useOutsideChanges } from "./useOutsideChanges";
import type { useWorkspaces } from "./useWorkspaces";
import type { Actions } from "./useActions";
import type { Highlight } from "./useHighlight";
import type { Preferences } from "./usePreferences";
import type { Repository } from "./useRepository";
import type { Selection } from "./useSelection";

/** What App has made that the background work uses. */
interface Parts {
  snapshot: RepoSnapshot | null;
  repoPath: string | null;
  preferences: Preferences;
  /** Whether the history follows only first parents ("only this branch"). */
  firstParentOnly: boolean;
  dialog: OpenDialog;
  setDialog: (dialog: OpenDialog) => void;
  running: Actions["running"];
  act: Actions["act"];
  repo: Repository;
  selection: Selection;
  highlight: Highlight;
  lfs: ReturnType<typeof useLfsLocks>;
  prs: ReturnType<typeof usePullRequests>;
  workspaces: ReturnType<typeof useWorkspaces>;
  /** The commits loaded on their own: a search's matches, or a branch's missing commits. */
  wantedOnly: string[];
  setToast: (toast: ToastMessage) => void;
  /** Show your forks, over the commit list. */
  showForks: () => void;
  /** Show the themes in these files, in the Themes window. */
  openThemes: (files: string[]) => Promise<void>;
}

/**
 * The background work. Returns the Activity panel's log, what's being dragged over
 * the window, Fetch latest now, the servers forks are synced on, and the tabs with news.
 */
export function useBackgroundWork({ snapshot, repoPath, preferences, firstParentOnly, dialog, setDialog, running, act, repo, selection, highlight, lfs, prs, workspaces, wantedOnly, setToast, showForks, openThemes }: Parts) {
  // The latest state, for timers and window events that outlive a render.
  const latest = useRef({ snapshot, dialog, running, refresh: repo.refresh });
  latest.current = { snapshot, dialog, running, refresh: repo.refresh };
  const idle = () => !latest.current.dialog && !latest.current.running;
  const refreshAround = () => {
    lfs.refresh();
    prs.refresh();
  };

  // A folder dropped onto the window opens; a patch file is offered to apply. Coming back to
  // the window picks up changes made elsewhere (a commit in the terminal, an edit in the editor).
  const activity = useActivityLog();
  const dropping = useDrop((path) => {
    // A theme is shown in the Themes window, over anything that's open.
    if (isThemeFile(path)) return void openThemes([path]);
    if (latest.current.dialog) return;
    if (isPatchFile(path) && latest.current.snapshot && !latest.current.snapshot.bare) setDialog({ kind: "applyPatch", file: path });
    else repo.load(path, "open");
  });
  // A folder from Explorer's Open in Tributary, while it's running: it opens in its tab, over
  // any window that was open (it was asked for).
  useOpenFolder((path) => {
    setDialog(null);
    repo.load(path, "open");
  });
  useWindowFocus(() => {
    if (!latest.current.snapshot || !idle() || repo.blockFocusRefresh.current) return;
    if (Date.now() - repo.lastLoad.current < FOCUS_REFRESH_INTERVAL) return;
    latest.current.refresh();
    refreshAround();
  });
  // Changes made outside the app show at once, or once what the app is doing is done.
  useOutsideChanges({ path: repoPath, idle: () => idle() && !repo.blockFocusRefresh.current, readAt: repo.readAt, refresh: repo.refresh });
  // Every workspace's repositories, not just the open one's: their history, the scheduled
  // fetch and background fetches go on while you're in another.
  useLocalHistory({ tabs: workspaces.all, minutes: preferences.historyMinutes, maxMB: preferences.historyMaxMB, days: preferences.historyDays });
  const fetchLatestNow = useScheduledFetch({
    tabs: workspaces.all,
    days: preferences.scheduleDays,
    time: preferences.scheduleTime,
    last: preferences.scheduleLast,
    setLast: preferences.setScheduleLast,
    setRun: preferences.setScheduleRun,
    activePath: snapshot?.path ?? null,
    fetchActive: async () => Boolean(await act({ kind: "fetchLatest" })),
    notify: setToast,
  });
  // Your forks with Auto on, synced by themselves (Settings → Forks), on the servers you sign in to.
  const forkServers = useForkServers();
  useForkSync({
    shown: preferences.forksShown,
    auto: preferences.forksAuto,
    servers: forkServers,
    every: preferences.forksEvery,
    run: preferences.forksRun,
    setRun: preferences.setForksRun,
    notify: setToast,
    onShow: snapshot ? showForks : null,
  });
  // A pull request merged or closed on the site moved the remote's branches: fetch now.
  const prLeftOpen = useLeftOpen(repoPath, prs.list);
  const tabNews = useBackgroundFetch({
    nudge: prLeftOpen,
    snapshot,
    tabs: workspaces.all,
    enabled: preferences.autoFetch,
    minutes: preferences.fetchMinutes,
    notices: preferences.newCommitNotices,
    isBusy: () => !idle(),
    afterFetch: () => {
      if (idle()) latest.current.refresh();
      refreshAround();
    },
    notify: setToast,
    pull: () => act({ kind: "pull" }),
    show: (id) => selection.select(id),
    // In its workspace, switching to it if that's another.
    switchTab: workspaces.openRepository,
  });
  // The "only this branch" setting changed: reload.
  const firstParentLoaded = snapshot?.firstParent;
  useEffect(() => {
    if (firstParentLoaded !== undefined && firstParentLoaded !== firstParentOnly) latest.current.refresh();
  }, [firstParentOnly, firstParentLoaded]);
  // A file's history or a search's matches shown on their own, another file's or search's,
  // or all of the history again: reload.
  const partLoaded = snapshot && [...snapshot.paths, "", ...snapshot.only].join("\n");
  const partWanted = [...highlight.onlyPaths, "", ...wantedOnly].join("\n");
  useEffect(() => {
    if (partLoaded !== undefined && partLoaded !== partWanted) latest.current.refresh();
  }, [partLoaded, partWanted]);
  return { activity, dropping, fetchLatestNow, forkServers, tabNews };
}
