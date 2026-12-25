import { useLayoutEffect, type RefObject } from "react";
import type { CommitRow, RefKind } from "../../api";
import { laneColor } from "../../lib/colors";
import type { CurveStyle } from "../../lib/appearance";
import type { CanvasColors } from "../../lib/applyAppearance";
import type { GraphColours } from "../../lib/branchColours";
import type { Slot } from "../../lib/days";
import type { Lane } from "../../lib/lanes";
import { canvasScale } from "../../lib/platform";
import { paintGraph } from "../graphPainter";
import { GRAPH_PADDING, nodeAvatarSize } from "./layout";

/**
 * Size a canvas for `ratio` of its pixels to a CSS pixel (the screen's pixel density unless
 * given), and get it ready to draw in CSS pixels.
 */
function prepare(element: HTMLCanvasElement, width: number, height: number, ratio = window.devicePixelRatio || 1) {
  const pixelWidth = Math.ceil(width * ratio);
  const pixelHeight = Math.ceil(height * ratio);
  if (element.width !== pixelWidth) element.width = pixelWidth;
  if (element.height !== pixelHeight) element.height = pixelHeight;
  element.style.width = `${width}px`;
  element.style.height = `${height}px`;
  const ctx = element.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

interface GraphInput {
  commits: CommitRow[];
  slots: Slot[];
  /** The rendered rows, from `first` up to `last`. */
  first: number;
  last: number;
  width: number;
  /** How far the graph is scrolled sideways: what's drawn at the canvas's left edge. */
  left: number;
  rowHeight: number;
  /** Compact rows, whose pictures are smaller. */
  dense: boolean;
  headId: string | null;
  selectedId: string | null;
  focusIds: Set<string> | null;
  colors: CanvasColors;
  /** Each commit's colours and its lines'. */
  graphColours: GraphColours;
  curves: CurveStyle;
  laneWidth: number;
  /** Commits are authors' pictures (ListRow): the painter leaves them out. */
  avatars: boolean;
  /** A branch's lanes, lit up: the pointer is on one of its labels. */
  litLanes: Lane[];
}

/** Draw the graph for the rendered rows. */
export function useGraphCanvas(canvas: RefObject<HTMLCanvasElement | null>, input: GraphInput) {
  const { commits, slots, first, last, width, left, rowHeight, dense, headId, selectedId, focusIds, colors, graphColours, curves, laneWidth, avatars, litLanes } = input;
  useLayoutEffect(() => {
    if (!canvas.current) return;
    // Finer than the screen below 200%, for smooth curves (see canvasScale).
    const scale = canvasScale();
    const ctx = prepare(canvas.current, width, Math.max(0, last - first) * rowHeight, scale);
    if (!ctx) return;
    ctx.translate(-left, 0);
    paintGraph(ctx, commits, slots, first, last, {
      rowHeight,
      laneWidth,
      padding: GRAPH_PADDING,
      headId,
      selectedId,
      focusIds,
      background: colors.background,
      selectedBackground: colors.selectedBackground,
      ring: colors.ring,
      lanes: colors.lanes,
      colours: graphColours,
      curves,
      avatars,
      pictureSize: nodeAvatarSize(dense),
      litLanes,
      blurScale: scale / (window.devicePixelRatio || 1),
    });
  }, [canvas, commits, slots, first, last, width, left, headId, selectedId, rowHeight, dense, focusIds, colors, graphColours, curves, laneWidth, avatars, litLanes]);
}

/** A mark next to the scrollbar. */
export interface ScrollMark {
  /**
   * A branch's tip ("remote" when it's only a remote's branches that are there, not one of
   * your own), a search match, the checked-out commit, a selected one, or where you left off
   * (useSinceLastHere).
   */
  kind: "branch" | "remote" | "match" | "head" | "selected" | "leftOff";
  /** The commit it marks. */
  index: number;
  /** How far down the strip it is, in pixels. */
  y: number;
  color: string;
  /** Not drawn: it's a remote branch's, too close to another's (APART). It can still be pointed at. */
  crowded?: boolean;
}

/**
 * How far apart the marks of remote branches are at least, in pixels: there can be hundreds,
 * which would fill the strip from top to bottom.
 */
const APART = 4;

interface MarkInput {
  commits: CommitRow[];
  /** The list row of each commit. */
  slotOf: number[];
  indexById: Map<string, number>;
  rowHeight: number;
  /** The height of everything in the list, and of the strip (the part on screen). */
  contentHeight: number;
  height: number;
  matchIds: Set<string> | null;
  headId: string | null;
  selectedIds: Set<string>;
  /** Where you left off when you were last here: the commit main was on. */
  leftOffId?: string | null;
  colors: CanvasColors;
  /** Each commit's colours: a branch's tip is marked in its colour. */
  graphColours?: GraphColours;
}

/** The marks next to the scrollbar, in the order they're drawn (later ones on top). */
export function scrollMarks(input: MarkInput): ScrollMark[] {
  const { commits, slotOf, indexById, rowHeight, contentHeight, height, matchIds, headId, selectedIds, leftOffId, colors, graphColours } = input;
  const total = Math.max(contentHeight, height);
  const marks: ScrollMark[] = [];
  const yOf = (index: number) => ((slotOf[index] + 0.5) * rowHeight * height) / total;
  const add = (kind: ScrollMark["kind"], index: number | undefined, color: string) => {
    if (index !== undefined) marks.push({ kind, index, color, y: yOf(index) });
  };
  // The last remote branch's mark drawn so far: the commits go down the strip in order.
  let drawnAt = -Infinity;
  commits.forEach((commit, index) => {
    const has = (kind: RefKind) => commit.refs.some((ref) => ref.kind === kind);
    const local = has("branch");
    if (!local && !has("remote")) return;
    const color = graphColours?.byId.get(commit.id)?.node ?? laneColor(commit.graph.column, colors.lanes);
    if (local) return add("branch", index, color);
    const y = yOf(index);
    const crowded = Math.round(y) - drawnAt < APART;
    if (!crowded) drawnAt = Math.round(y);
    marks.push({ kind: "remote", index, color, y, ...(crowded && { crowded }) });
  });
  matchIds?.forEach((id) => add("match", indexById.get(id), colors.match));
  if (leftOffId) add("leftOff", indexById.get(leftOffId), colors.accent);
  if (headId) add("head", indexById.get(headId), colors.accent);
  selectedIds.forEach((id) => add("selected", indexById.get(id), colors.ring));
  return marks;
}

/** How close to a mark the pointer has to be to point at it, in pixels. */
const NEAR = 4;
/** How close when no mark is that near: marks are 2 pixels tall, which is little to hit. */
export const REACH = 7;

/**
 * The marks the pointer is on, at `y` down the strip, nearest first: those within a few
 * pixels, or else the nearest commit's a little further away. Your branches are on the
 * strip's left and the remotes' on its right (markRect): with some of both there, those on
 * the side the pointer is on (`right`) come before the other side's.
 */
export function marksNear(marks: ScrollMark[], y: number, right = false): ScrollMark[] {
  const away = (mark: ScrollMark) => Math.abs(mark.y - y);
  const [here, across] = right ? (["remote", "branch"] as const) : (["branch", "remote"] as const);
  const inOrder = (found: ScrollMark[]) => {
    const both = found.some((mark) => mark.kind === here);
    const last = (mark: ScrollMark) => Number(both && mark.kind === across);
    return found.sort((a, b) => last(a) - last(b) || away(a) - away(b));
  };
  const near = marks.filter((mark) => away(mark) <= NEAR);
  if (near.length > 0) return inOrder(near);
  const reached = inOrder(marks.filter((mark) => away(mark) <= REACH));
  return reached.filter((mark) => mark.index === reached[0].index);
}

/** How thick each kind of mark is, and how far in from the strip's edges (a branch's is on one side: markRect). */
const MARK_SIZE: Record<ScrollMark["kind"], { size: number; inset: number }> = {
  branch: { size: 2, inset: 1 },
  remote: { size: 2, inset: 1 },
  match: { size: 2, inset: 1 },
  head: { size: 3, inset: 0 },
  selected: { size: 2, inset: 0 },
  leftOff: { size: 2, inset: 0 },
};

/**
 * Where a mark is drawn on a strip `width` wide: its rectangle, in pixels from the strip's
 * top left. Your branches' marks are on its left half and the remotes' on its right, a pixel
 * apart, so neither hides the other. The insets are for the 12px strip beside a scrollbar: a
 * narrower one takes less off (nothing, for a branch's half: there's little enough of it).
 */
export function markRect(mark: ScrollMark, width: number) {
  const { size, inset: most } = MARK_SIZE[mark.kind];
  const y = Math.round(mark.y - size / 2);
  if (mark.kind === "branch" || mark.kind === "remote") {
    const inset = width < 12 ? 0 : most;
    const middle = Math.round(width / 2);
    return mark.kind === "branch" ? { x: inset, y, width: middle - inset, height: size } : { x: middle + 1, y, width: width - inset - middle - 1, height: size };
  }
  const inset = most * Math.min(1, width / 12);
  return { x: inset, y, width: width - inset * 2, height: size };
}

/** How strong a remote branch's mark is drawn: fainter than your own branches'. */
const REMOTE_ALPHA = 0.6;

/**
 * Draws the marks next to the scrollbar: branch tips, search matches, the checked-out commit
 * and the selection. The marks of the commits in `lit` are left out: the pointer is on them,
 * and they're drawn glowing over the scrollbar instead (MarkHover).
 */
export function useScrollMarkers(
  canvas: RefObject<HTMLCanvasElement | null>,
  marks: ScrollMark[],
  viewport: { height: number; scrollbar: number },
  lit: ReadonlySet<number>,
) {
  useLayoutEffect(() => {
    // Under the scrollbar; with scrollbars that overlay the content, a thin strip at the edge.
    const width = viewport.scrollbar || 6;
    const { height } = viewport;
    if (!canvas.current || !height) return;
    const ctx = prepare(canvas.current, width, height);
    if (!ctx) return;
    for (const mark of marks) {
      if (mark.crowded || lit.has(mark.index)) continue;
      const rect = markRect(mark, width);
      ctx.globalAlpha = mark.kind === "remote" ? REMOTE_ALPHA : 1;
      ctx.fillStyle = mark.color;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    }
  }, [canvas, viewport, marks, lit]);
}
