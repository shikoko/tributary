import { useCallback, useEffect, useRef, type RefObject } from "react";
import { isNews, together, type Changed, type ReadAt } from "../lib/outsideChanges";
import { useRepositoryWatch } from "./useWindowEvents";

/** While a change waits for Tributary to be done with something, how often to look whether it is. */
const LOOK_AGAIN = 250;

interface Options {
  /** The open repository's folder. */
  path: string | null;
  /** Nothing is running, loading or asked about. */
  idle: () => boolean;
  readAt: RefObject<ReadAt>;
  /** Load the repository again. */
  refresh: () => void;
}

/**
 * Loads the open repository again when it changes outside Tributary (an editor, the terminal,
 * an agent). What Tributary changes itself is reported too, but has been read again by then.
 * A change that comes while something runs, loads or is asked about waits until that's over:
 * what's read then may have it.
 */
export function useOutsideChanges({ path, idle, readAt, refresh }: Options) {
  const latest = useRef({ idle, refresh });
  latest.current = { idle, refresh };
  const waiting = useRef<Changed | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const look = useCallback(() => {
    window.clearTimeout(timer.current);
    const changed = waiting.current;
    if (!changed) return;
    if (!latest.current.idle()) {
      timer.current = window.setTimeout(look, LOOK_AGAIN);
      return;
    }
    waiting.current = null;
    if (isNews(changed, readAt.current)) latest.current.refresh();
  }, [readAt]);

  useRepositoryWatch(path, (changed) => {
    waiting.current = together(waiting.current, changed);
    look();
  });
  // Another repository is loaded whole when it opens.
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      waiting.current = null;
    },
    [path],
  );
}
