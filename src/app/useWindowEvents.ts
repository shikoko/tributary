import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { activityLog, onActivity, onOpenFolder, onRepoChanged, stopWatching, watchRepository, type LogEntry, type RepoChanged } from "../api";
import { ACTIVITY_SIZE } from "./constants";
import { keepFailure } from "../lib/problems";
import { isThemeFile } from "../lib/themes/text";

/** Call `listen` once, and its unlisten when the component goes away (even if that's before it resolved). */
export function useSubscription(listen: () => Promise<() => void>) {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let disposed = false;
    const quietly = (unlisten: () => void) => {
      try {
        unlisten();
      } catch {
        // Already gone.
      }
    };
    listen()
      .then((unlisten) => (disposed ? quietly(unlisten) : (stop = unlisten)))
      .catch(() => {});
    return () => {
      disposed = true;
      if (stop) quietly(stop);
    };
    // Subscribes once: what `listen` hands its events to is reached through a ref or a
    // state setter, never a value from the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** The git commands Tributary ran: what's already been run, then each new one as it happens. */
export function useActivityLog() {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  /** Entries up to this id were cleared. */
  const [cleared, setCleared] = useState(0);
  useEffect(() => {
    activityLog()
      .then(setEntries)
      .catch(() => {});
  }, []);
  useSubscription(() => onActivity((entry) => setEntries((current) => [...current.slice(1 - ACTIVITY_SIZE), entry])));
  const shown = entries.filter((entry) => entry.id > cleared);
  return { entries: shown, clear: () => setCleared(entries[entries.length - 1]?.id ?? 0) };
}

/** What's dragged over the window: a theme's file, or anything else (a folder, a patch). */
export type Dropping = "theme" | "folder";

/** Files dragged onto the window: what's over it, if anything, and `onDrop` with the path of what's dropped. */
export function useDrop(onDrop: (path: string) => void) {
  const [dropping, setDropping] = useState<Dropping | null>(null);
  const handler = useRef(onDrop);
  handler.current = onDrop;
  useSubscription(() =>
    getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") setDropping(payload.paths[0] && isThemeFile(payload.paths[0]) ? "theme" : "folder");
      // It says what's over the window only as it comes in.
      else if (payload.type === "over") setDropping((now) => now ?? "folder");
      else if (payload.type === "leave") setDropping(null);
      else if (payload.type === "drop") {
        setDropping(null);
        if (payload.paths[0]) handler.current(payload.paths[0]);
      }
    }),
  );
  return dropping;
}

/** `onOpen` with each folder Tributary is asked to open while it's running (Explorer's Open in Tributary). */
export function useOpenFolder(onOpen: (path: string) => void) {
  const handler = useRef(onOpen);
  handler.current = onOpen;
  useSubscription(() => onOpenFolder((path) => handler.current(path)));
}

/** `onFocus` when you come back to the window (to pick up changes made elsewhere). */
export function useWindowFocus(onFocus: () => void) {
  const handler = useRef(onFocus);
  handler.current = onFocus;
  // The DOM event covers most cases; the window event also catches the app being
  // activated while the web page itself already had focus.
  useEffect(() => {
    const listener = () => handler.current();
    window.addEventListener("focus", listener);
    return () => window.removeEventListener("focus", listener);
  }, []);
  useSubscription(() => getCurrentWindow().onFocusChanged(({ payload: focused }) => focused && handler.current()));
}
export type ActivityLog = ReturnType<typeof useActivityLog>;

/**
 * Watch the repository at `path` for changes made outside the app (an editor, the terminal,
 * an agent), calling `onChange` after each burst of them, Tributary's own too, with when
 * they were. Without a repository, nothing is watched. If watching isn't possible (too many folders, say), coming back to the window
 * still picks changes up.
 */
export function useRepositoryWatch(path: string | null, onChange: (changed: RepoChanged) => void) {
  const handler = useRef(onChange);
  handler.current = onChange;
  const watched = useRef(path);
  watched.current = path;
  useEffect(() => {
    (path ? watchRepository(path) : stopWatching()).catch(keepFailure("watching the repository for changes"));
  }, [path]);
  useSubscription(() => onRepoChanged((changed) => changed.path === watched.current && handler.current(changed)));
}
