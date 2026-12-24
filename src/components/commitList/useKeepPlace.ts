import { useLayoutEffect, useRef, type RefObject } from "react";
import type { CommitRow } from "../../api";
import type { Slot } from "../../lib/days";
import type { ListPlace } from "../../lib/place";

/** The list's rows, top to bottom: commits, and the dividers between periods. */
export interface Rows {
  commits: CommitRow[];
  slots: Slot[];
}

/** The commit in row `row`, or null for a divider (or past the last). */
function commitIn({ commits, slots }: Rows, row: number): string | null {
  const slot = slots[row];
  return typeof slot === "number" ? commits[slot].id : null;
}

/**
 * How many rows the list has to scroll by, when its rows change from `before` to those `rowOf`
 * finds commits in, for the commits on screen (from row `first` to row `last`) to stay where
 * they are: the first of them that's still listed does. With none left, the next one after them
 * comes to the top. At the top of the list it stays there, where what's new comes in.
 */
export function rowsMoved(before: Rows, rowOf: (id: string) => number | undefined, first: number, last: number): number {
  if (first <= 0) return 0;
  const now = (row: number) => {
    const id = commitIn(before, row);
    return id === null ? undefined : rowOf(id);
  };
  for (let row = first; row < before.slots.length; row++) {
    const found = now(row);
    if (found !== undefined) return found - (row <= last ? row : first);
  }
  // Everything from here down went: the end of what's left.
  for (let row = first - 1; row >= 0; row--) {
    const found = now(row);
    if (found !== undefined) return found - first;
  }
  return -first;
}

/** Where a list scrolled to `scrollTop` is, to come back to. */
export function placeAt(rows: Rows, rowHeight: number, scrollTop: number): ListPlace {
  const first = Math.floor(scrollTop / rowHeight);
  if (first <= 0) return { scrollTop };
  for (let row = first; row < rows.slots.length; row++) {
    const id = commitIn(rows, row);
    if (id !== null) return { scrollTop, row: { id, past: scrollTop - row * rowHeight } };
  }
  return { scrollTop };
}

/** How far to scroll to be back at `place`: to its commit, wherever that is now, or else as far as it was. */
export function scrollTopFor(place: ListPlace | null, rowOf: (id: string) => number | undefined, rowHeight: number): number {
  if (!place) return 0;
  const row = place.row && rowOf(place.row.id);
  return row === undefined ? place.scrollTop : Math.max(0, row * rowHeight + place.row!.past);
}

/**
 * Keeps the commits on screen where they are when others come or go above them: a branch deleted
 * or fetched, a stash, the uncommitted changes' row. `scrollTop` is how far the list was last
 * known to be scrolled, and `onMoved` is told how far it is now, before anything is painted.
 */
export function useKeepPlace(scroller: RefObject<HTMLDivElement | null>, rows: Rows, rowOf: (id: string) => number | undefined, rowHeight: number, scrollTop: number, onMoved: (scrollTop: number) => void) {
  const { commits, slots } = rows;
  const drawn = useRef({ commits, slots, rowHeight });
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = { commits, slots, rowHeight };
    const element = scroller.current;
    // Rows of another height: the selected commit comes into view (useRevealSelected).
    if (!element || before.slots === slots || before.rowHeight !== rowHeight) return;
    // A shorter list has been scrolled up to its new end already: from where it was before that.
    const atTheEnd = element.scrollTop >= element.scrollHeight - element.clientHeight - 1;
    const from = atTheEnd ? Math.max(scrollTop, element.scrollTop) : element.scrollTop;
    const moved = rowsMoved(before, rowOf, Math.floor(from / rowHeight), Math.ceil((from + element.clientHeight) / rowHeight) - 1);
    if (moved !== 0) element.scrollTop = from + moved * rowHeight;
    onMoved(element.scrollTop);
    // Only when the rows change: scrolling is the list's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commits, slots, rowHeight]);
}
