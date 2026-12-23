// How the parts of the Themes window's preview are coloured: each says which of the theme's
// colours it uses, so a click on it can find them, and pointing at a colour can light it up.
import type { CSSProperties } from "react";

/** Some colours are only ever see-through, or are written as channels under another name. */
const CHANNELS: Record<string, string> = { "--safe-text": "--safe-rgb" };
const channelsOf = (role: string) => CHANNELS[role] ?? `${role}-rgb`;
const colour = (role: string) => (role === "--pink" ? "rgb(var(--pink-rgb))" : `var(${role})`);

export interface Paint {
  /** The colour of its words. */
  ink?: string;
  /** What's behind them; with `tint`, a see-through version of it, and with `to`, fading into that. */
  fill?: string;
  tint?: number;
  to?: string;
  /** Its border. */
  line?: string;
  shadow?: string;
}

/** What goes on an element of the preview to colour it. */
export interface Painted {
  style: CSSProperties;
  "data-ink"?: string;
  "data-fill"?: string;
  "data-line"?: string;
}

const list = (...roles: (string | undefined)[]) => roles.filter(Boolean).join(" ") || undefined;

/** Colour an element of the page. */
export function paint({ ink, fill, tint, to, line, shadow }: Paint, more?: CSSProperties): Painted {
  const style: CSSProperties = { ...more };
  if (ink) style.color = colour(ink);
  if (fill) style.background = to ? `linear-gradient(135deg, ${colour(fill)}, ${colour(to)})` : tint ? `rgb(var(${channelsOf(fill)}) / ${tint})` : colour(fill);
  if (line) style.borderColor = colour(line);
  if (shadow) style.boxShadow = `0 8px 22px ${colour(shadow)}`;
  return { style, "data-ink": list(ink), "data-fill": list(fill, to), "data-line": list(line, shadow) };
}

/** Colour a shape in a drawing: what it's filled with, or the colour of its line. */
export function draw({ ink, fill, line }: { ink?: string; fill?: string; line?: string }): Painted {
  const inside = ink ?? fill;
  return {
    style: { ...(inside && { fill: colour(inside) }), ...(line && { stroke: colour(line) }) },
    "data-ink": ink,
    "data-fill": fill,
    "data-line": line,
  };
}

/** The most colours a click finds: past those, they're of things around what was clicked. */
const MOST = 5;

const rolesIn = (element: Element | null | undefined, kind: "ink" | "fill" | "line") => element?.getAttribute(`data-${kind}`)?.split(" ") ?? [];

/** The part of the preview at `element`: the nearest with colours of its own. */
export const partAt = (element: Element) => element.closest("[data-ink], [data-fill], [data-line]");

/** The colours seen at `element`: its words' (if it has any), its border's, and what's behind it. */
export function coloursAt(element: Element): string[] {
  const part = partAt(element);
  if (!part) return [];
  const behind = part.closest("[data-fill]");
  const words = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
  const found = [...(words ? rolesIn(element.closest("[data-ink]"), "ink") : []), ...rolesIn(part, "line"), ...rolesIn(behind, "fill")];
  return [...new Set(found)].slice(0, MOST);
}

/** Every part of `scene` drawn in `role`. */
export const drawnIn = (scene: Element, role: string) => [...scene.querySelectorAll(`[data-ink~="${role}"], [data-fill~="${role}"], [data-line~="${role}"]`)];
