import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { CommitRow } from "../../api";
import { lessMotion } from "../../lib/motion";
import { laneX, type GraphMetrics } from "../graphPainter";
import { wheelPixels } from "./useMarkJump";

/** How far in from its edges the graph fades out, where there are more lanes past them. */
const FADE = 28;
/** How long a turn of the wheel counts from where the last one is still gliding to, in milliseconds. */
const GLIDING = 400;
/** How long a picked commit's lane is kept in view as the graph's column changes width: its details may be sliding in, in milliseconds. */
const SETTLING = 800;

/** Where the graph is, sideways: how far it's scrolled, of the most it can be, and the width it's seen through. */
interface Sideways {
  left: number;
  most: number;
  width: number;
}

/**
 * How far to scroll the graph for what's at `x` in it to be in view, with `room` on both sides
 * of it: as little as it takes, so not at all when it's in view already.
 */
export function leftFor(x: number, room: number, { left, most, width }: Sideways): number {
  const beside = Math.min(room, width / 2);
  if (x - beside < left) return Math.max(0, x - beside);
  if (x + beside > left + width) return Math.min(most, x + beside - width);
  return left;
}

/**
 * How far a turn of the wheel goes sideways, as the system counts it: with Shift held, or with a
 * wheel or a touchpad that goes sideways itself. 0 for one that goes up or down, however askew.
 */
export function sidewaysTurn({ deltaX, deltaY, shiftKey, ctrlKey }: Pick<WheelEvent, "deltaX" | "deltaY" | "shiftKey" | "ctrlKey">): number {
  // With Ctrl it zooms. With Shift, most systems have turned the wheel's way sideways already.
  if (ctrlKey) return 0;
  if (shiftKey) return deltaX || deltaY;
  return Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : 0;
}

interface Input {
  /** What the wheel is turned over: the list, and the graph's scrollbar in front of it. */
  body: RefObject<HTMLElement | null>;
  scroller: RefObject<HTMLElement | null>;
  /** How wide the lanes on screen are, and the column they're seen through. */
  lanesWidth: number;
  width: number;
  metrics: GraphMetrics;
  commits: CommitRow[];
  indexById: Map<string, number>;
  slotOf: number[];
  scrollTop: number;
  /** The height of the list on screen. */
  height: number;
  selectedId: string | null;
  /** Goes up each time a commit is picked. */
  picks: number;
  /** How far it was scrolled when the list was left, to start there; null the first time. */
  start: number | null;
  onScroll: (left: number) => void;
}

/**
 * Scrolls the graph sideways when more lanes are on screen than its column has room for: with
 * its scrollbar (GraphScrollbar, which `bar` is for), the wheel with Shift held, a touchpad, or
 * the left and right arrow keys. A commit that's picked has its lane brought into view, once its
 * row is on screen; `reveal` does so for one the list went to without picking it.
 *
 * The scrollbar's own place is the graph's: with fewer lanes on screen it's as far along as it
 * still goes, and back at the start once they all fit.
 */
export function useGraphScroll(input: Input) {
  const { body, scroller, lanesWidth, width, metrics, commits, indexById, slotOf, scrollTop, height, selectedId, picks, start } = input;
  const bar = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(start ?? 0);
  const most = Math.max(0, lanesWidth - width);
  const wide = most > 0;
  const left = Math.min(scrolled, most);
  const aim = useRef({ left: 0, until: 0 });
  /** The commit whose lane is to be in view, once its row is; `done` once it has been, for a column `width` wide. */
  const toReveal = useRef<{ id: string; glide: boolean; done?: { width: number; until: number } } | null>(start === null && selectedId ? { id: selectedId, glide: false } : null);

  const scrollTo = (to: number, glide: boolean) => {
    const target = Math.max(0, Math.min(most, to));
    aim.current = { left: target, until: glide ? performance.now() + GLIDING : 0 };
    bar.current?.scrollTo({ left: target, behavior: glide && !lessMotion() ? "smooth" : "auto" });
  };
  /** From where it's gliding to, so quick turns of the wheel add up. */
  const scrollBy = (by: number, glide: boolean) => {
    toReveal.current = null;
    const from = performance.now() < aim.current.until ? aim.current.left : (bar.current?.scrollLeft ?? 0);
    scrollTo(from + by, glide);
  };

  const onWheel = (event: WheelEvent) => {
    const by = sidewaysTurn(event);
    if (by !== 0) {
      event.preventDefault();
      // A mouse's wheel turns in steps: it glides from one to the next. A touchpad's are small.
      scrollBy(wheelPixels({ deltaY: by, deltaMode: event.deltaMode }, metrics.laneWidth, width), event.shiftKey);
    } else if (scroller.current && !event.ctrlKey && bar.current?.contains(event.target as Node)) {
      // The scrollbar is in front of the list, not in it, so the wheel wouldn't scroll the list.
      scroller.current.scrollTop += wheelPixels(event, metrics.rowHeight, height);
    }
  };
  const latest = useRef(onWheel);
  latest.current = onWheel;
  useEffect(() => {
    const element = body.current;
    if (!element || !wide) return;
    const turn = (event: WheelEvent) => latest.current(event);
    // Not passive, as React's own is: the list mustn't scroll too.
    element.addEventListener("wheel", turn, { passive: false });
    return () => element.removeEventListener("wheel", turn);
  }, [body, wide]);

  // The scrollbar comes in where the graph is.
  useLayoutEffect(() => {
    if (bar.current) bar.current.scrollLeft = left;
    // Only as it comes and goes: it's the scrollbar's own to move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide]);
  // With every lane on screen in view, the graph is back at its start (not before it's been measured).
  useEffect(() => {
    if (!wide && height > 0) setScrolled(0);
  }, [wide, height]);

  const seen = useRef(picks);
  useEffect(() => {
    if (seen.current !== picks) {
      seen.current = picks;
      toReveal.current = selectedId ? { id: selectedId, glide: true } : null;
    }
    const wanted = toReveal.current;
    const index = wanted ? indexById.get(wanted.id) : undefined;
    if (!wanted || index === undefined || wanted.done?.width === width) return;
    if (wanted.done && performance.now() > wanted.done.until) {
      toReveal.current = null;
      return;
    }
    const top = slotOf[index] * metrics.rowHeight - scrollTop;
    if (top + metrics.rowHeight <= 0 || top >= height) return;
    const to = leftFor(laneX(commits[index].graph.column, metrics), metrics.laneWidth * 1.5, { left, most, width });
    if (to !== left) scrollTo(to, wanted.glide && !wanted.done);
    wanted.done = { width, until: wanted.done?.until ?? performance.now() + SETTLING };
  });

  return {
    bar,
    wide,
    left,
    reveal: (id: string) => {
      toReveal.current = { id, glide: true };
    },
    /** The scrollbar is being pressed: from here on the graph is where it's dragged. */
    onPress: () => {
      toReveal.current = null;
    },
    /** The scrollbar moved. */
    onScroll: () => {
      const now = Math.round(bar.current?.scrollLeft ?? 0);
      if (now === scrolled) return;
      setScrolled(now);
      input.onScroll(now);
    },
    /** The left and right arrow keys, a lane at a time: whether the key was one of them. */
    onKey: ({ key, altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent) => {
      if (!wide || altKey || ctrlKey || metaKey || shiftKey || (key !== "ArrowLeft" && key !== "ArrowRight")) return false;
      scrollBy(key === "ArrowLeft" ? -metrics.laneWidth : metrics.laneWidth, true);
      return true;
    },
    /** For the list: how far along the graph is, and how far in it fades out at each edge. */
    style: {
      "--graph-left": `${left}px`,
      "--graph-fade-start": `${Math.min(FADE, left)}px`,
      "--graph-fade-end": `${Math.min(FADE, most - left)}px`,
    },
  };
}
