import { useEffect, useRef, useState, type RefObject } from "react";

/** How long a commit you jump to is outlined when it arrives, in milliseconds. */
const ARRIVAL = 1300;

/**
 * Bring the selected commit into view when it's picked (`picks` goes up each time, for the
 * same commit too) or the rows change height, once: as soon as it's on the list, which may
 * take more commits to load. Refreshes (a fetch, files changing, a branch deleted) recompute
 * the rows too, and select another commit when the one selected went, but they don't move the
 * list: otherwise scrolling away from the selected commit kept snapping back to it. Nor does
 * opening it where it was left (`restored`).
 *
 * A commit you jump to (from the sidebar, a search, a link in the details…) is outlined
 * when it arrives, so your eye finds it; not one picked in the list, where you're looking
 * already (call `pickedHere` just before selecting it), nor the one selected when the list
 * opens. `arrival` is the commit outlined now, with a key that's new each time; `outline`
 * outlines one the list went to without selecting it (useMarkJump).
 */
export function useRevealSelected(
  scroller: RefObject<HTMLDivElement | null>,
  { selectedId, selectedIndex, picks, restored }: { selectedId: string | null; selectedIndex: number; picks: number; restored: boolean },
  slotOf: number[],
  rowHeight: number,
) {
  const reveal = useRef<string | null>(restored ? null : selectedId);
  const fromList = useRef(false);
  const arriving = useRef<string | null>(null);
  /** What the commit was last brought into view for. */
  const seen = useRef({ picks, rowHeight });
  const [arrival, setArrival] = useState<{ id: string; key: number } | null>(null);
  const outline = (id: string) => setArrival((current) => ({ id, key: (current?.key ?? 0) + 1 }));
  useEffect(() => {
    if (!arrival) return;
    const timer = window.setTimeout(() => setArrival(null), ARRIVAL);
    return () => window.clearTimeout(timer);
  }, [arrival]);
  useEffect(() => {
    const last = seen.current;
    if (last.picks === picks && last.rowHeight === rowHeight) return;
    seen.current = { picks, rowHeight };
    reveal.current = selectedId;
    if (last.picks === picks) return;
    arriving.current = fromList.current ? null : selectedId;
    fromList.current = false;
  }, [selectedId, picks, rowHeight]);
  useEffect(() => {
    const element = scroller.current;
    if (!element || selectedIndex < 0 || reveal.current !== selectedId) return;
    reveal.current = null;
    if (selectedId && arriving.current === selectedId) {
      arriving.current = null;
      outline(selectedId);
    }
    const top = slotOf[selectedIndex] * rowHeight;
    const bottom = top + rowHeight;
    const viewTop = element.scrollTop;
    const viewBottom = viewTop + element.clientHeight;
    if (top >= viewTop && bottom <= viewBottom) return;
    const nearby = top >= viewTop - 2 * rowHeight && bottom <= viewBottom + 2 * rowHeight;
    if (!nearby) {
      // A jump (for example to a parent commit): centre it.
      element.scrollTop = top - element.clientHeight / 2 + rowHeight / 2;
    } else if (top < viewTop) {
      element.scrollTop = top;
    } else {
      element.scrollTop = bottom - element.clientHeight;
    }
  }, [scroller, selectedIndex, slotOf, rowHeight, selectedId, picks]);

  const pickedHere = () => {
    fromList.current = true;
  };
  return { arrival, outline, pickedHere };
}
