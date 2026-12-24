import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { errorKind, initRepository, openRepository, PAGE_SIZE, startupFolders, uncommittedChanges, type Action, type ErrorKind, type RepoSnapshot } from "../api";
import { moveRepository, openedThroughLink } from "../lib/movedRepository";
import type { ReadAt } from "../lib/outsideChanges";
import { loadPlace, type Place } from "../lib/place";
import { loadRecent, noteBranch, rememberRepo } from "../lib/recent";
import { readVisibility } from "../lib/repoPrefs";
import { readSetting } from "../lib/settings";
import type { Tab } from "../components/TabBar";
import type { Busy } from "./constants";
import { setWindowTitle } from "./window";
import { t } from "../i18n";
import { whileCurrent } from "../lib/whileCurrent";

export type LoadMode = "open" | "refresh" | "more";

/** An error shown above the commit list, with what can be done about it. */
export interface RepoError {
  message: string;
  /** What kind of failure it is, when the app knows (the backend says). */
  kind?: ErrorKind | null;
  /** Stash the changes in the way and run this again. */
  retry?: Action;
  /** The branch is checked out in this other working tree. */
  worktree?: string;
  /** A hook stopped this commit or push: it again, without the hook. */
  skipHooks?: Action;
  /** There didn't seem to be room for its Git LFS files: it again, without checking. */
  anyway?: Action;
  /** Loading the repository failed: the next load clears it. Others stay until dismissed. */
  fromLoad?: boolean;
  /** What failed, to run again. */
  action?: Action;
  /** Where the checked-out branch's remote branch was before it ran: what had been seen of it. */
  upstreamWas?: string | null;
}

/** What the rest of the app does when the open repository changes. */
export interface RepositoryEvents {
  /**
   * A repository was opened (a new one, or another tab): start fresh, back at `place`. Comes
   * after `shown`. `link`: the path it was opened by, when that's a link into WSL.
   */
  opened: (next: RepoSnapshot, place: Place | null, link: string | null) => void;
  /** New data for the open repository: after opening, refreshing or loading more. */
  shown: (next: RepoSnapshot, mode: LoadMode) => void;
  /** No repository is open any more. */
  closed: () => void;
  /** Something to tell the user, like "Created a repository in …". */
  notify: (text: string) => void;
}

interface Options {
  setTabs: (update: (tabs: Tab[]) => Tab[]) => void;
  setActiveTab: (path: string | null) => void;
  /** Load only the checked-out branch's first-parent history. */
  firstParentOnly: boolean;
  /** Load only the commits that changed these paths (a file's history on its own), when refreshing. */
  onlyPaths: { readonly current: string[] };
  /** Load only these commits (a search's matches on their own), when refreshing. */
  onlyIds: { readonly current: string[] };
  events: RepositoryEvents;
}

/**
 * The open repository: loading it (graph first, then uncommitted changes), refreshing it,
 * opening, creating and closing repositories, and reopening the last one on launch.
 */
export function useRepository({ setTabs, setActiveTab, firstParentOnly, onlyPaths, onlyIds, events }: Options) {
  const [snapshot, setSnapshot] = useState<RepoSnapshot | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<RepoError | null>(null);
  const [recent, setRecent] = useState(loadRecent);
  /** Increases with every load, so answers to older loads can be ignored. */
  const loadCount = useRef(0);
  /** While a whole load is under way: reading only the changes then would leave out the rest of it. */
  const loadingAll = useRef(false);
  /** The repository on screen, for work that finishes later. */
  const shown = useRef<RepoSnapshot | null>(null);
  shown.current = snapshot;
  /** When the last load finished, in milliseconds. */
  const lastLoad = useRef(0);
  /** When reading what's on screen began, to tell which changes to the repository it has. */
  const readAt = useRef<ReadAt>({ files: 0, history: 0 });
  /** True while something loads or a file picker is open: refreshing on focus waits. */
  const blockFocusRefresh = useRef(false);
  // The latest options, so `load` stays the same function.
  const latest = useRef({ firstParentOnly, onlyPaths, onlyIds, events, setTabs, setActiveTab });
  latest.current = { firstParentOnly, onlyPaths, onlyIds, events, setTabs, setActiveTab };

  const load = useCallback(async (path: string, mode: LoadMode, limit = PAGE_SIZE) => {
    const { firstParentOnly: firstParent, onlyPaths, onlyIds, events, setTabs, setActiveTab } = latest.current;
    // A repository opens with all of its history: a file's history or a search starts again in it.
    const paths = mode === "open" ? [] : onlyPaths.current;
    const only = mode === "open" ? [] : onlyIds.current;
    const request = ++loadCount.current;
    loadingAll.current = true;
    blockFocusRefresh.current = true;
    setBusy(mode === "open" ? { kind: "open", path } : { kind: mode });
    // A refresh (after a fetch, or when files change) mustn't take away what an action
    // said went wrong before anyone could read it: only an earlier load's error goes.
    setError((shown) => (mode === "open" || shown?.fromLoad ? null : shown));
    const current = () => request === loadCount.current;
    const began = Date.now();
    const show = (next: RepoSnapshot) => {
      readAt.current = { files: mode === "open" ? 0 : began, history: began };
      setSnapshot(next);
      events.shown(next, mode);
      setRecent(noteBranch(next.path, next.headBranch));
    };
    try {
      if (mode === "open") {
        // Show the graph first: reading uncommitted changes can take a while in big
        // working trees, so they follow in a second load.
        const next = await openRepository(path, limit, false, firstParent, readVisibility(path));
        if (!current()) return;
        const link = openedThroughLink(path, next) ? path : null;
        if (link) moveRepository(link, next.path);
        show(next);
        events.opened(next, loadPlace(next.path), link);
        setRecent(rememberRepo(next.path, next.name, next.headBranch));
        setTabs((tabs) => {
          const tab = { path: next.path, name: next.name };
          const index = tabs.findIndex((t) => t.path === next.path || t.path === path);
          if (index < 0) return [...tabs, tab];
          return tabs.map((t, i) => (i === index ? tab : t)).filter((t, i) => i === index || t.path !== next.path);
        });
        setActiveTab(next.path);
        setWindowTitle(t("useRepository.nextnameTributary", { nextName: next.name }));
        setBusy(null);
        const beganAll = Date.now();
        const full = await openRepository(path, limit, true, firstParent, readVisibility(next.path)).catch(() => null);
        if (current() && full) {
          readAt.current = { files: beganAll, history: full.worktree ? beganAll : began };
          if (full.worktree) setSnapshot(full);
        }
      } else {
        // The graph is already on screen, so load everything at once to avoid flicker.
        const next = await openRepository(path, limit, true, firstParent, readVisibility(path), paths, only);
        if (current()) show(next);
      }
    } catch (e) {
      if (current()) setError({ message: String(e), kind: errorKind(e), fromLoad: true });
    } finally {
      if (current()) {
        setBusy(null);
        loadingAll.current = false;
        blockFocusRefresh.current = false;
        lastLoad.current = Date.now();
      }
    }
  }, []);

  /**
   * After something that changed only the uncommitted changes (staging a file, say): read them
   * again, and nothing else, which is much quicker in a big repository. Everything is loaded
   * when that isn't enough: the first change or the last one also adds or takes away their row
   * in the history, and a file's history on its own has that row only when it's the file's.
   */
  const loadChanges = useCallback(
    async (path: string, limit = PAGE_SIZE) => {
      const before = shown.current;
      const everything = () => load(path, "refresh", limit);
      if (loadingAll.current || before?.path !== path || !before.worktree || before.paths.length > 0) return everything();
      const request = ++loadCount.current;
      blockFocusRefresh.current = true;
      setBusy({ kind: "refresh" });
      const began = Date.now();
      const worktree = await uncommittedChanges(path).catch(() => null);
      // Something else was loaded meanwhile, with the changes as they are now.
      if (request !== loadCount.current) return;
      if (!worktree) return everything();
      const next = { ...before, worktree };
      readAt.current = { ...readAt.current, files: began };
      setSnapshot(next);
      latest.current.events.shown(next, "refresh");
      setBusy(null);
      blockFocusRefresh.current = false;
    },
    [load],
  );

  /** Reload the open repository, keeping as many commits as are loaded now. */
  const refresh = useCallback(() => {
    if (snapshot) load(snapshot.path, "refresh", Math.max(PAGE_SIZE, snapshot.commits.length));
  }, [snapshot, load]);

  /** Run `work` (which shows a file picker) without refreshing when the window gets the focus back. */
  const whilePicking = useCallback(async (work: () => Promise<void>) => {
    blockFocusRefresh.current = true;
    try {
      await work();
    } catch (e) {
      setError({ message: String(e), kind: errorKind(e) });
    } finally {
      blockFocusRefresh.current = false;
    }
  }, []);

  const pick = useCallback(
    () =>
      whilePicking(async () => {
        const path = await open({ directory: true, multiple: false, title: t("useRepository.openAGitRepository") });
        if (typeof path === "string") await load(path, "open");
      }),
    [whilePicking, load],
  );

  /** Create a repository in a folder you choose, and open it. */
  const create = useCallback(
    () =>
      whilePicking(async () => {
        const path = await open({ directory: true, multiple: false, title: t("useRepository.chooseAFolderForTheNew") });
        if (typeof path !== "string") return;
        const message = await initRepository(path);
        await load(path, "open");
        latest.current.events.notify(message);
      }),
    [whilePicking, load],
  );

  /** Make the folder at `path` a repository (it isn't one yet), and open it. */
  const createIn = useCallback(
    (path: string) =>
      whilePicking(async () => {
        const message = await initRepository(path);
        await load(path, "open");
        latest.current.events.notify(message);
      }),
    [whilePicking, load],
  );

  /** Close the repository, for the start screen. */
  const close = useCallback(() => {
    loadCount.current++;
    loadingAll.current = false;
    setSnapshot(null);
    setError(null);
    setBusy(null);
    blockFocusRefresh.current = false;
    latest.current.events.closed();
    latest.current.setActiveTab(null);
    setWindowTitle("Tributary");
  }, []);

  // On launch, the folders Tributary was started with (Explorer's Open in Tributary), each in
  // its tab; or else your tabs again (or the last repository).
  useEffect(() => {
    return whileCurrent(
      startupFolders(),
      async (folders) => {
        if (folders.length > 0) {
          for (const folder of folders) await load(folder, "open");
          return;
        }
        if (!readSetting("reopenLast", true)) return;
        const active = readSetting<string | null>("tabs.active", null);
        const tabs = readSetting<Tab[]>("tabs.list", []);
        const path = active ?? tabs[0]?.path ?? loadRecent()[0]?.path;
        if (path) load(path, "open");
      },
    );
  }, [load]);

  return { snapshot, busy, error, setError, recent, setRecent, load, loadChanges, refresh, pick, create, createIn, close, whilePicking, blockFocusRefresh, lastLoad, readAt };
}

export type Repository = ReturnType<typeof useRepository>;
