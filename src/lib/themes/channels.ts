// A theme's roles come in families: a colour, and the same colour as channels for see-through
// versions of it (--accent and --accent-rgb). This keeps a family together when one changes.
import { parseHex, type Rgb } from "../colourMath";
import type { Roles } from "./types";

export const channels = (rgb: Rgb) => rgb.map(Math.round).join(" ");

/** Roles that are one colour, in several strengths or under another name. */
const TOGETHER: Record<string, string[]> = {
  "--shadow": ["--shadow-strong"],
  "--scrim": ["--scrim-soft"],
  "--safe-text": ["--safe-rgb"],
  "--on-check-failure": ["--on-danger"],
};

/** Give `role` a colour (`#rrggbb`), and what goes with it: its channels, and its other strengths. */
export function setRole(roles: Roles, role: string, colour: string) {
  const rgb = parseHex(colour);
  if (!rgb) return;
  for (const name of [role, ...(TOGETHER[role] ?? [])]) {
    if (name.endsWith("-rgb")) {
      roles[name] = channels(rgb);
      continue;
    }
    // A see-through colour stays as see-through as it was.
    const alpha = /^rgba\(.*,\s*([\d.]+)\)$/.exec(roles[name] ?? "")?.[1];
    if (name in roles) roles[name] = alpha ? `rgba(${rgb.map(Math.round).join(", ")}, ${alpha})` : colour;
    if (`${name}-rgb` in roles) roles[`${name}-rgb`] = channels(rgb);
  }
}

/** A role's colour as `#rrggbb`, whichever way it's written. */
export function readRole(roles: Roles, role: string): string {
  const value = roles[role] ?? roles[`${role}-rgb`] ?? "";
  if (value.startsWith("#")) return value.toLowerCase();
  const parts = value.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
  if (parts.length < 3) return "#000000";
  return `#${parts.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;
}
