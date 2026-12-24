// Catppuccin's four themes (https://catppuccin.com, MIT licence): their palettes, and which of
// a palette's colours each of Tributary's roles takes, after Catppuccin's style guide. Text the
// palette has a little too close to what's behind it is moved until it reads at 4.5 to 1, as
// contrast.test.ts asks of every theme.
import { t } from "../../i18n";
import { BLACK, contrast, mix as mixRgb, parseHex, readable, textOn, toHex, WHITE, type Rgb } from "../colourMath";
import { FILL_CONTRAST, partners } from "../palettes";
import { channels, setRole } from "./channels";
import { TRIBUTARY } from "./tributary";
import type { AccentChoice, Look, Roles } from "./types";

export type Flavour = "latte" | "frappe" | "macchiato" | "mocha";
const FLAVOURS: Flavour[] = ["latte", "frappe", "macchiato", "mocha"];

/** The palettes, version 1.8.0: each colour in Latte, Frappé, Macchiato and Mocha. */
const PALETTE = {
  rosewater: ["#dc8a78", "#f2d5cf", "#f4dbd6", "#f5e0dc"],
  flamingo: ["#dd7878", "#eebebe", "#f0c6c6", "#f2cdcd"],
  pink: ["#ea76cb", "#f4b8e4", "#f5bde6", "#f5c2e7"],
  mauve: ["#8839ef", "#ca9ee6", "#c6a0f6", "#cba6f7"],
  red: ["#d20f39", "#e78284", "#ed8796", "#f38ba8"],
  maroon: ["#e64553", "#ea999c", "#ee99a0", "#eba0ac"],
  peach: ["#fe640b", "#ef9f76", "#f5a97f", "#fab387"],
  yellow: ["#df8e1d", "#e5c890", "#eed49f", "#f9e2af"],
  green: ["#40a02b", "#a6d189", "#a6da95", "#a6e3a1"],
  teal: ["#179299", "#81c8be", "#8bd5ca", "#94e2d5"],
  sky: ["#04a5e5", "#99d1db", "#91d7e3", "#89dceb"],
  sapphire: ["#209fb5", "#85c1dc", "#7dc4e4", "#74c7ec"],
  blue: ["#1e66f5", "#8caaee", "#8aadf4", "#89b4fa"],
  lavender: ["#7287fd", "#babbf1", "#b7bdf8", "#b4befe"],
  text: ["#4c4f69", "#c6d0f5", "#cad3f5", "#cdd6f4"],
  subtext1: ["#5c5f77", "#b5bfe2", "#b8c0e0", "#bac2de"],
  subtext0: ["#6c6f85", "#a5adce", "#a5adcb", "#a6adc8"],
  overlay2: ["#7c7f93", "#949cbb", "#939ab7", "#9399b2"],
  overlay1: ["#8c8fa1", "#838ba7", "#8087a2", "#7f849c"],
  overlay0: ["#9ca0b0", "#737994", "#6e738d", "#6c7086"],
  surface2: ["#acb0be", "#626880", "#5b6078", "#585b70"],
  surface1: ["#bcc0cc", "#51576d", "#494d64", "#45475a"],
  surface0: ["#ccd0da", "#414559", "#363a4f", "#313244"],
  base: ["#eff1f5", "#303446", "#24273a", "#1e1e2e"],
  mantle: ["#e6e9ef", "#292c3c", "#1e2030", "#181825"],
  crust: ["#dce0e8", "#232634", "#181926", "#11111b"],
} satisfies Record<string, [latte: string, frappe: string, macchiato: string, mocha: string]>;

type Palette = Record<keyof typeof PALETTE, string>;

const paletteOf = (flavour: Flavour) => Object.fromEntries(Object.entries(PALETTE).map(([name, colours]) => [name, colours[FLAVOURS.indexOf(flavour)]])) as Palette;

/** The accents to choose from, by Catppuccin's names for them: the first is the usual one. */
const ACCENTS: { name: string; color: keyof Palette; end: keyof Palette; pair: keyof Palette }[] = [
  { name: t("catppuccin.mauve"), color: "mauve", end: "blue", pair: "teal" },
  { name: t("appearance.blue"), color: "blue", end: "lavender", pair: "teal" },
  { name: t("appearance.pink"), color: "pink", end: "mauve", pair: "teal" },
  { name: t("catppuccin.red"), color: "red", end: "peach", pair: "teal" },
  { name: t("catppuccin.peach"), color: "peach", end: "yellow", pair: "mauve" },
  { name: t("catppuccin.yellow"), color: "yellow", end: "peach", pair: "mauve" },
  { name: t("appearance.green"), color: "green", end: "teal", pair: "mauve" },
  { name: t("appearance.teal"), color: "teal", end: "sky", pair: "mauve" },
  { name: t("catppuccin.lavender"), color: "lavender", end: "mauve", pair: "teal" },
];

export function catppuccinAccents(flavour: Flavour): AccentChoice[] {
  const p = paletteOf(flavour);
  return ACCENTS.map(({ name, color, end, pair }) => ({ name, color: p[color], end: p[end], pair: p[pair] }));
}

const rgb = (hex: string) => parseHex(hex) as Rgb;
const mix = (a: string, b: string, amount: number) => toHex(mixRgb(rgb(a), rgb(b), amount));

/** `colour`, moved towards `toward` until it reads at `min` on all of `on`. */
function legible(colour: string, on: string[], toward: string, min: number): string {
  let result = colour;
  for (let step = 1; step <= 60 && on.some((behind) => contrast(rgb(result), rgb(behind)) < min); step++) result = mix(colour, toward, step / 60);
  return result;
}

/** What the window, its panels, menus, rows and tabs are filled with, and the text on them. */
function neutrals(p: Palette, dark: boolean): { roles: Roles; surfaces: string[] } {
  const raised = dark ? mix(p.base, p.surface0, 0.75) : mix(p.base, "#ffffff", 0.55);
  const hover = mix(p.base, p.surface0, dark ? 0.45 : 0.4);
  const selected = dark ? mix(p.base, p.surface1, 0.62) : mix(p.base, p.surface0, 0.75);
  const chromeRaised = mix(p.crust, p.mantle, dark ? 0.6 : 0.5);
  const surfaces = [p.base, p.mantle, raised, hover, selected, p.crust, chromeRaised];
  const toward = dark ? "#ffffff" : mix(p.text, "#000000", 0.75);
  return {
    surfaces,
    roles: {
      "--bg": p.base,
      "--bg-panel": p.mantle,
      "--bg-raised": raised,
      "--bg-hover": hover,
      "--bg-selected": selected,
      "--bg-active": dark ? mix(p.base, p.surface1, 0.9) : p.surface0,
      "--chrome": p.crust,
      "--chrome-raised": chromeRaised,
      "--chrome-hover": dark ? p.mantle : mix(p.crust, p.surface0, 0.6),
      "--checker-a": hover,
      "--checker-b": p.mantle,
      "--border": dark ? mix(p.base, p.surface0, 0.9) : p.surface0,
      "--border-strong": p.surface1,
      "--border-hover": p.surface2,
      "--text": legible(p.text, surfaces, toward, 6.3),
      "--text-secondary": legible(p.subtext1, surfaces, toward, 5.5),
      "--text-muted": legible(p.subtext0, surfaces, toward, 4.95),
      "--text-faint": legible(p.overlay2, surfaces, toward, 4.55),
      "--knob": dark ? p.text : p.overlay1,
      "--on-bright": dark ? p.crust : "#0d0f13",
      "--on-lane": dark ? p.crust : "#ffffff",
      "--on-danger": dark ? p.crust : "#ffffff",
      "--graph-ring": dark ? "#ffffff" : p.text,
      "--match": p.yellow,
      "--kind-other": p.overlay0,
      "--team-other": p.overlay0,
    },
  };
}

/** The accent's roles: pastel buttons with dark words on them, or in Latte deep ones with white words. */
function accentOf(accent: string, flavour: Flavour, p: Palette, ink: (colour: string, min?: number) => string): Roles {
  const dark = flavour !== "latte";
  const [end, pair] = partners(accent, catppuccinAccents(flavour));
  const words = dark ? p.crust : "#ffffff";
  const fill = (colour: string) => toHex(readable(rgb(colour), rgb(words), dark ? WHITE : BLACK, FILL_CONTRAST));
  const away = dark ? "#ffffff" : "#000000";
  return {
    "--accent": accent,
    "--accent-2": end,
    "--accent-pair": pair,
    "--accent-fill": fill(accent),
    "--accent-fill-2": fill(end),
    "--on-accent-fill": words,
    "--on-accent": textOn(mix(accent, end, 0.5)),
    "--accent-ink": ink(accent),
    "--accent-text": ink(mix(accent, away, dark ? 0.3 : 0.2), 5),
    "--accent-soft-text": ink(mix(accent, p.text, 0.5)),
    "--accent-strong-text": ink(mix(accent, away, 0.5), 6),
  };
}

/** One of Catppuccin's themes, with `accent` (`#rrggbb`) in place of its own when given. */
export function catppuccin(flavour: Flavour, accent: string | undefined, blueOrange: boolean): Look {
  const p = paletteOf(flavour);
  const dark = flavour !== "latte";
  const away = dark ? "#ffffff" : "#000000";
  const { roles: plain, surfaces } = neutrals(p, dark);
  const ink = (colour: string, min = 4.55, extra: string[] = []) => legible(colour, [...surfaces, ...extra], away, min);
  // A count of changed files, on a tint of its colour.
  const count = (colour: string, tint = colour) => ink(colour, 4.55, surfaces.map((surface) => mix(surface, tint, 0.13)));
  const [added, removed] = blueOrange ? [p.blue, p.peach] : [p.green, p.red];
  const deepRed = (min: number) => (dark ? p.red : legible(p.red, ["#ffffff"], "#000000", min));
  const code = (colour: string) => ink(colour, 4.5);
  const given: Roles = {
    ...plain,
    ...accentOf(accent ?? p.mauve, flavour, p, ink),
    "--info": p.sapphire,
    "--info-text": ink(mix(p.sapphire, p.text, 0.4)),
    "--info-strong-text": ink(mix(p.sapphire, away, 0.5), 6),
    "--danger": p.red,
    "--danger-text": ink(mix(p.red, away, dark ? 0.35 : 0.2)),
    "--danger-strong-text": ink(p.red),
    "--danger-bright-text": ink(mix(p.red, away, 0.5)),
    "--danger-solid": deepRed(5.4),
    "--danger-solid-hover": dark ? p.maroon : deepRed(6.4),
    "--on-danger-solid": dark ? p.crust : "#ffffff",
    "--warning": p.peach,
    "--warning-text": ink(p.peach),
    "--warning-soft-text": ink(mix(p.peach, p.text, 0.3)),
    "--warning-strong-text": ink(mix(p.peach, away, 0.45)),
    "--notice": p.yellow,
    "--notice-text": ink(mix(p.yellow, p.text, 0.3)),
    "--success": p.green,
    "--success-text": ink(mix(p.green, p.text, 0.3)),
    "--success-strong-text": ink(mix(p.green, away, 0.4)),
    "--safe-text": ink(p.green),
    "--check-pending": p.peach,
    "--check-success": p.green,
    "--check-failure": p.red,
    "--on-check-pending": textOn(p.peach),
    "--on-check-success": textOn(p.green),
    "--on-check-failure": textOn(p.red),
    "--added": added,
    "--added-number": ink(mix(added, p.overlay2, 0.35)),
    "--added-ink": count(added),
    "--removed": removed,
    "--removed-number": ink(mix(removed, p.overlay2, 0.35)),
    "--modified-ink": count(p.peach),
    "--deleted-ink": count(p.red),
    "--purple": p.mauve,
    "--teal": p.teal,
    "--syntax-keyword": code(p.mauve),
    "--syntax-string": code(p.green),
    "--syntax-number": code(p.peach),
    "--syntax-comment": plain["--text-faint"],
    "--syntax-function": code(p.blue),
    "--syntax-type": code(p.yellow),
    "--syntax-attribute": code(p.sky),
    "--syntax-tag": code(p.red),
    "--kind-code": p.blue,
    "--kind-art": p.peach,
    "--kind-levels": p.teal,
    "--kind-audio": p.yellow,
  };
  // What a palette has no say in (shadows, scrollbars, the logo) is Tributary's own.
  const roles = { ...TRIBUTARY[dark ? "dark" : "light"] };
  for (const [role, colour] of Object.entries(given)) setRole(roles, role, colour);
  roles["--safe-rgb"] = channels(rgb(p.green));
  roles["--pink-rgb"] = channels(rgb(p.pink));
  const lanes = [p.blue, p.pink, p.green, p.peach, p.mauve, p.teal, p.maroon, p.yellow, p.sapphire, p.flamingo, p.sky, p.lavender];
  return {
    dark,
    roles,
    lanes,
    branches: { main: p.yellow, features: p.blue, fixes: p.red, releases: p.green, other: p.mauve },
    // Initials are dark in every theme: Latte's deeper colours are lightened to suit.
    avatars: lanes.map((colour) => toHex(readable(rgb(colour), rgb(roles["--on-bright"]), WHITE, 4.6))),
  };
}
