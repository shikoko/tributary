import { useRef, type MouseEvent, type PointerEvent, type RefObject, type WheelEvent } from "react";
import { REACH, type ScrollMark } from "./canvases";
import type { MarkAt } from "./useMarkStrip";

/** The least the scrollbar's thumb is tall, in pixels: its min-height in theme.css. */
export const SHORTEST_THUMB = 17;
/** How far the pointer may move between pressing and letting go for it to be a click, in pixels. */
const STILL = 3;

/** Where the scrollbar's thumb is, in pixels from its top; null when everything's on screen, without one. */
export function thumbAt(scrollTop: number, height: number, contentHeight: number): { top: number; bottom: number } | null {
  if (height <= 0 || contentHeight <= height) return null;
  const length = Math.min(height, Math.max((height * height) / contentHeight, SHORTEST_THUMB));
  const top = (scrollTop / (contentHeight - height)) * (height - length);
  return { top, bottom: top + length };
}

/** How far a turn of the wheel scrolls, in pixels: the system may count it in lines or screens. */
export function wheelPixels({ deltaY, deltaMode }: { deltaY: number; deltaMode: number }, rowHeight: number, height: number): number {
  if (deltaMode === 1) return deltaY * rowHeight;
  if (deltaMode === 2) return deltaY * height;
  return deltaY;
}

interface Input {
  scroller: RefObject<HTMLElement | null>;
  /** Where the pointer is on the strip, and the marks there, nearest first (useMarkStrip). */
  markAt: MarkAt | null;
  setMarkAt: (at: MarkAt | null) => void;
  near: ScrollMark[];
  scrollTop: number;
  /** The height of everything in the list. */
  contentHeight: number;
  viewport: { height: number; scrollbar: number };
  /** The list row of each commit. */
  slotOf: number[];
  rowHeight: number;
  /** The pointer is on the strip, so not on a row. */
  onStrip: () => void;
  /** The list went to this commit's mark. */
  onJump: (index: number) => void;
}

/**
 * The pointer on the strip beside the scrollbar: which marks it's on, and a click on one,
 * which scrolls straight to its commit (the nearest, when there are several) without
 * selecting it.
 *
 * A scrollbar pages the list as it's pressed, and a page can't stop it. So where a mark is, a
 * target lies over the scrollbar and takes the press (`target`: where it goes and what it
 * does; null for none). Not over the scrollbar's thumb, which is still there to drag: on it,
 * letting go without having dragged is the click. `body` is for the list's body, which has
 * the strip and the target in it.
 */
export function useMarkJump(input: Input) {
  const { scroller, markAt, setMarkAt, near, scrollTop, contentHeight, viewport, slotOf, rowHeight, onStrip, onJump } = input;
  const thumb = thumbAt(scrollTop, viewport.height, contentHeight);
  const onThumb = Boolean(markAt?.onBar && thumb && markAt.y >= thumb.top && markAt.y <= thumb.bottom);
  // Where the button went down on a mark, and where the list was: `index` is the commit to go
  // to when it's let go of, for a press on the thumb.
  const press = useRef<{ x: number; y: number; scrollTop: number; index: number | null } | null>(null);
  const still = (event: PointerEvent) => press.current !== null && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) <= STILL;

  const goTo = (index: number) => {
    const list = scroller.current;
    if (!list) return;
    // For the arrow keys, as when the scrollbar itself is pressed.
    list.focus({ preventScroll: true });
    list.scrollTop = (slotOf[index] + 0.5) * rowHeight - list.clientHeight / 2;
    onJump(index);
  };

  const body = {
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      // A hand moves a little as it clicks: the card stays.
      if (event.buttons !== 0 && still(event)) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const width = viewport.scrollbar || 6;
      if (event.buttons === 0 && contentHeight > 0 && event.clientX >= rect.right - width - 2) {
        onStrip();
        const strip = { top: rect.top, right: rect.right, bottom: rect.top + viewport.height, width };
        const y = Math.min(Math.max(event.clientY - rect.top, 0), viewport.height);
        setMarkAt({ y, onBar: event.clientX >= rect.right - viewport.scrollbar, onRight: event.clientX >= rect.right - width / 2, strip });
      } else if (markAt) setMarkAt(null);
    },
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const on = event.button === 0 && near.length > 0;
      press.current = on ? { x: event.clientX, y: event.clientY, scrollTop: scroller.current?.scrollTop ?? 0, index: onThumb ? near[0].index : null } : null;
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const pressed = press.current;
      if (pressed && pressed.index !== null && still(event) && scroller.current?.scrollTop === pressed.scrollTop) goTo(pressed.index);
      press.current = null;
    },
    onPointerLeave: () => setMarkAt(null),
  };

  if (!markAt || near.length === 0 || onThumb) return { body, target: null };
  const top = Math.max(0, near[0].y - REACH);
  const target = {
    style: { top, height: Math.min(viewport.height, near[0].y + REACH) - top, width: markAt.strip.width + 2 },
    onMouseDown: (event: MouseEvent) => {
      if (event.button !== 0) return;
      // The focus stays in the list.
      event.preventDefault();
      goTo(near[0].index);
    },
    // It's beside the list, not in it, so the wheel wouldn't scroll the list.
    onWheel: (event: WheelEvent) => {
      if (scroller.current && !event.ctrlKey) scroller.current.scrollTop += wheelPixels(event, rowHeight, viewport.height);
    },
  };
  return { body, target };
}
