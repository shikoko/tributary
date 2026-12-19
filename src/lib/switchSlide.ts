// Switching between a switch's buttons (.diff-switch: the Activity panel's tabs, Details and
// Changes, the diff's Picture and Text…): the highlight behind the picked button slides to the
// next one picked, and the Activity panel's list fades out and glides in from the side of the
// tab picked. None of it with reduced motion (see motion.ts's animate).

/** A box in its switch, in CSS pixels from the switch's padding edge. */
export interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How long the highlight takes to slide from one button to another, and how it eases: quick away, gentle to settle. */
export const SLIDE_MS = 260;
export const SLIDE_EASE = "cubic-bezier(0.3, 0.6, 0.3, 1)";

/** How long a tab's list takes to fade out, and the next one to glide in. */
export const LEAVE_MS = 110;
export const ENTER_MS = 230;
export const ENTER_EASE = "cubic-bezier(0.2, 0.7, 0.3, 1)";

/** How far a list moves as it fades out, and the next comes in from, in CSS pixels. */
export const LEAVE_PX = 16;
export const ENTER_PX = 28;

/**
 * Where `box` is in `around` (both as drawn on screen), in `around`'s own CSS pixels: from its
 * padding edge, `clientLeft` and `clientTop` in from its border, and unscaled when it's drawn
 * `scale` times its size (a panel growing open, say).
 */
export function placeIn(box: DOMRect | Place, around: DOMRect | Place, clientLeft = 0, clientTop = 0, scale = 1): Place {
  return {
    left: (box.left - around.left) / scale - clientLeft,
    top: (box.top - around.top) / scale - clientTop,
    width: box.width / scale,
    height: box.height / scale,
  };
}

/**
 * How many times its size an element is drawn, from its width on screen and its layout width
 * (whole pixels, so anything within a pixel of it counts as drawn at its size).
 */
export function drawnScale(drawnWidth: number, layoutWidth: number): number {
  return layoutWidth > 0 && Math.abs(drawnWidth - layoutWidth) >= 1 ? drawnWidth / layoutWidth : 1;
}

/** Whether two places differ by more than rounding. */
export function moved(from: Place, to: Place): boolean {
  return Math.abs(from.left - to.left) > 0.01 || Math.abs(from.top - to.top) > 0.01 || Math.abs(from.width - to.width) > 0.01 || Math.abs(from.height - to.height) > 0.01;
}

/** The place as CSS, for a style or a keyframe. */
export function placeStyle(place: Place): { left: string; top: string; width: string; height: string } {
  return { left: `${place.left}px`, top: `${place.top}px`, width: `${place.width}px`, height: `${place.height}px` };
}

/** The highlight sliding from one button's place to another's. */
export function slideFrames(from: Place, to: Place): Keyframe[] {
  return [placeStyle(from), placeStyle(to)];
}

/** Which way the switch moved: 1 to a button further along (right, in a left-to-right row), -1 back. */
export function direction<T>(order: readonly T[], from: T, to: T): 1 | -1 {
  return order.indexOf(to) >= order.indexOf(from) ? 1 : -1;
}

/** A tab's list leaving: fading, a little way back from where the next comes in. */
export function leaveFrames(way: 1 | -1): Keyframe[] {
  return [
    { opacity: 1, transform: "none" },
    { opacity: 0, transform: `translateX(${-way * LEAVE_PX}px)` },
  ];
}

/** The next tab's list coming in: fading in as it glides into place from the side of the tab picked. */
export function enterFrames(way: 1 | -1): Keyframe[] {
  return [
    { opacity: 0, transform: `translateX(${way * ENTER_PX}px)` },
    { opacity: 1, transform: "none" },
  ];
}
