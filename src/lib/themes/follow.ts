// How the rest of a theme follows its main colours. Each colour keeps its place beside the one
// it goes with: a panel a little lighter than the background stays as much lighter, quieter text
// stays as much quieter, and a warning's text turns to the new warnings' hue. With nothing
// changed, nothing moves, so a theme of yours starts out as the one it's made from.
import { contrast, fromLab, luminance, parseHex, textOn, toHex, toLab, type Lab, type Rgb } from "../colourMath";
import { readRole, setRole } from "./channels";
import { READ_ON } from "./roles";
import { TRIBUTARY } from "./tributary";
import type { Look, MainColour, Roles } from "./types";

type Main = Partial<Record<MainColour, string>>;

const rgb = (hex: string) => parseHex(hex) as Rgb;

/** Whether white reads better on `background` than black: a dark theme's. */
export const isDark = (background: string) => luminance(rgb(background)) < 0.18;

/** The greys, and what else sits between the background and the text. */
const NEUTRALS = [
  "--bg", "--bg-panel", "--bg-raised", "--bg-hover", "--bg-selected", "--bg-active", "--chrome", "--chrome-raised", "--chrome-hover", "--checker-a", "--checker-b",
  "--border", "--border-strong", "--border-hover", "--text", "--text-secondary", "--text-muted", "--text-faint", "--scrollbar", "--scrollbar-hover", "--kind-other", "--team-other",
];

/** What a dark and a light theme have the other way round: Tributary's own of the new kind. */
const BY_KIND = ["--overlay-rgb", "--shadow", "--shadow-strong", "--scrim", "--scrim-soft", "--sunken", "--knob", "--graph-ring", "--logo-ink", "--logo-tile-top", "--logo-tile-bottom"];

/** The colours that turn with each main colour, but for the accent's (which are worked out with it). */
const FAMILIES: Record<"added" | "removed" | "warnings", { role: string; roles: string[]; diff: string[] }> = {
  added: {
    role: "--success",
    roles: ["--success", "--success-text", "--success-strong-text", "--safe-text", "--check-success"],
    diff: ["--added", "--added-number", "--added-ink"],
  },
  removed: {
    role: "--danger",
    roles: ["--danger", "--danger-text", "--danger-strong-text", "--danger-bright-text", "--danger-solid", "--danger-solid-hover", "--check-failure", "--deleted-ink"],
    diff: ["--removed", "--removed-number"],
  },
  warnings: {
    role: "--warning",
    roles: ["--warning", "--warning-text", "--warning-soft-text", "--warning-strong-text", "--notice", "--notice-text", "--check-pending", "--modified-ink"],
    diff: [],
  },
};

/** Text for `background` when the theme's own no longer reads on it: the usual one for a light or dark theme. */
function textFor(text: string, background: string): string {
  return contrast(rgb(text), rgb(background)) >= 7 ? text : TRIBUTARY[isDark(background) ? "dark" : "light"]["--text"];
}

/** A colour's place between one background and text, as the same place between two others. */
function between(from: [Lab, Lab], to: [Lab, Lab], turned: boolean) {
  const [b0, t0] = from;
  const [b1, t1] = to;
  return (colour: string): string => {
    const lab = toLab(rgb(colour));
    let place = (lab[0] - b0[0]) / (t0[0] - b0[0] || 1);
    const tint = [1, 2].map((i) => lab[i] - (b0[i] + place * (t0[i] - b0[i])));
    // From dark to light or back: a tab bar darker than a dark window is darker than a light one too.
    if (turned) place = Math.abs(place);
    return toHex(fromLab([b1[0] + place * (t1[0] - b1[0]), ...[1, 2].map((i) => b1[i] + place * (t1[i] - b1[i]) + tint[i - 1])] as Lab));
  };
}

/** `colour` turned from `from`'s hue to `to`'s, as much stronger or paler as `to` is. */
function turn(colour: string, from: string, to: string, text: boolean): string {
  if (colour === from) return to;
  const [lab, a, b] = [colour, from, to].map((hex) => toLab(rgb(hex)));
  const chroma = (x: Lab) => Math.hypot(x[1], x[2]);
  const hue = (x: Lab) => Math.atan2(x[2], x[1]);
  // A grey has no hue to turn from: take the new one's.
  const grey = chroma(a) < 0.02;
  const angle = grey ? hue(b) : hue(lab) + hue(b) - hue(a);
  const strength = grey ? chroma(b) : Math.min(chroma(lab) * (chroma(b) / chroma(a)), 0.37);
  // Text keeps its lightness, which is what makes it read; a fill gets lighter or darker with its colour.
  const lightness = text ? lab[0] : lab[0] + b[0] - a[0];
  return toHex(fromLab([lightness, strength * Math.cos(angle), strength * Math.sin(angle)]));
}

/** `role`'s lowest contrast with what it's read on. */
export function lowest(roles: Roles, role: string): number {
  return Math.min(...(READ_ON[role] ?? []).map((behind) => contrast(rgb(readRole(roles, role)), rgb(readRole(roles, behind)))));
}

/** `colour`, lighter or darker by as little as makes it stand out from all of `behind`, by `min` to 1. It keeps its hue. */
function apartFrom(colour: Rgb, behind: Rgb[], lighter: boolean, min: number): Rgb {
  const [lightness, a, b] = toLab(colour);
  const at = (value: number) => rgb(toHex(fromLab([value, a, b])));
  const enough = (value: number) => behind.every((on) => contrast(at(value), on) >= min);
  let [near, far] = [lightness, lighter ? 1 : 0];
  for (let step = 0; step < 12; step++) {
    const middle = (near + far) / 2;
    if (enough(middle)) far = middle;
    else near = middle;
  }
  return at(far);
}

/**
 * `role`'s colour in `roles`, moved until it reads on all it's on, at `min` to 1 (or as near as
 * it gets): lighter or darker, whichever takes the smaller step, unless only one is enough.
 */
export function madeReadable(roles: Roles, role: string, min = 4.5): string {
  const colour = readRole(roles, role);
  if (lowest(roles, role) >= min) return colour;
  const behind = READ_ON[role].map((name) => rgb(readRole(roles, name)));
  const towards = (lighter: boolean) => {
    const result = apartFrom(rgb(colour), behind, lighter, min);
    const reads = Math.min(...behind.map((on) => contrast(result, on)));
    return { hex: toHex(result), reads, moved: Math.abs(toLab(result)[0] - toLab(rgb(colour))[0]) };
  };
  const [up, down] = [towards(true), towards(false)];
  if (up.reads >= min && down.reads >= min) return up.moved <= down.moved ? up.hex : down.hex;
  return up.reads >= down.reads ? up.hex : down.hex;
}

/** The text, near-black or white, that reads better on most of `colours`. */
function readsOnMost(colours: string[]): string {
  const dark = colours.filter((colour) => textOn(colour) === "#0d0f13").length;
  return dark * 2 >= colours.length ? "#0d0f13" : "#ffffff";
}

/** `look` with its main colours changed to `main`, and the rest following. The accent is in it already. */
export function follow(look: Look, main: Main, blueOrange: boolean): Look {
  const { background, text } = main;
  const families = (["added", "removed", "warnings"] as const).filter((family) => main[family]);
  if (!background && !text && families.length === 0) return look;
  const roles = { ...look.roles };
  let { dark, lanes, branches } = look;
  if (background || text) {
    const [oldBg, oldText] = [readRole(roles, "--bg"), readRole(roles, "--text")];
    const newBg = background ?? oldBg;
    const newText = text ?? textFor(oldText, newBg);
    dark = isDark(newBg);
    const turned = dark !== look.dark;
    const place = between([toLab(rgb(oldBg)), toLab(rgb(oldText))], [toLab(rgb(newBg)), toLab(rgb(newText))], turned);
    for (const role of NEUTRALS) setRole(roles, role, place(readRole(look.roles, role)));
    setRole(roles, "--bg", newBg);
    setRole(roles, "--text", newText);
    if (turned) for (const role of BY_KIND) roles[role] = TRIBUTARY[dark ? "dark" : "light"][role];
    // The graph's colours stand out from the list behind them, as much as they did.
    const apart = (colour: string) => {
      const min = Math.min(2.2, contrast(rgb(colour), rgb(oldBg)));
      return contrast(rgb(colour), rgb(newBg)) >= min ? colour : toHex(apartFrom(rgb(colour), [rgb(newBg)], dark, min));
    };
    lanes = lanes.map(apart);
    branches = Object.fromEntries(Object.entries(branches).map(([kind, colour]) => [kind, apart(colour)])) as Look["branches"];
    if (turned) setRole(roles, "--on-lane", readsOnMost([branches.main, ...lanes]));
  }
  for (const family of families) {
    const { role: from, roles: with_, diff } = FAMILIES[family];
    // Blue and orange lines don't follow what passed and failed.
    for (const role of [...with_, ...(blueOrange ? [] : diff)]) setRole(roles, role, turn(readRole(look.roles, role), look.roles[from], main[family] as string, role in READ_ON));
  }
  // Text still reads on what's behind it, as well as it did (but the text you picked is yours).
  for (const role of Object.keys(READ_ON)) {
    if (role === "--text" && text) continue;
    const min = Math.min(4.5, lowest(look.roles, role));
    if (lowest(roles, role) >= min) continue;
    if (role.startsWith("--on-")) setRole(roles, role, textOn(readRole(roles, READ_ON[role][0])));
    if (lowest(roles, role) < min) setRole(roles, role, madeReadable(roles, role, min));
  }
  return { ...look, dark, roles, lanes, branches };
}
