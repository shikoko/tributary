// How Tributary looks, as it's kept in the settings: the themes, the accent, the graph's
// colours and how it draws, and the diff colours. What colours that comes to is worked out in
// themes/look.ts, and put on the page by applyAppearance.ts.
import { parseHex, toHex, type Rgb } from "./colourMath";
import { DEFAULT_ACCENT, LANE_PALETTES } from "./palettes";
import { accentOf, BUILT_IN, DEFAULT_THEMES } from "./themes/builtIn";
import { hex, ownIsDark, ownThemes } from "./themes/own";
import type { BuiltInId, OwnTheme } from "./themes/types";

export type ThemeChoice = "dark" | "light" | "system";
export type Theme = "dark" | "light";
export type LanePaletteName = "vivid" | "soft" | "safe";
/** The theme's own lane colours ("vivid", as Tributary's are), another palette, or the colours you chose. */
export type LaneChoice = LanePaletteName | "custom";
export type DiffColors = "green-red" | "blue-orange";
/**
 * How the graph's lines turn between lanes (graphPainter.ts). "mixed": smooth (like
 * Apple's corners) into the next lane, round for longer jumps.
 */
export type CurveStyle = "mixed" | "round" | "smooth" | "tight" | "sweep";
export const CURVE_STYLES: CurveStyle[] = ["mixed", "round", "smooth", "tight", "sweep"];
/** Commits in the graph: their authors' pictures (or initials), or dots. Merges are dots either way. */
export type GraphNodes = "authors" | "dots";
/**
 * How a dot on the graph (a merge, or any commit when the graph shows dots) shows its
 * checks: a small dot beside it, or the dot itself in the checks' colour, ringed in its
 * lane's colour ("ringed"), in its lane's colour with a ring of the checks' colour ("halo"),
 * or in the checks' colour alone ("filled").
 */
export type CiDots = "beside" | "ringed" | "halo" | "filled";
export const CI_DOTS: CiDots[] = ["beside", "ringed", "halo", "filled"];

/** A check's state, as its colour shows it: running, passed or failed. */
export type CheckState = "pending" | "success" | "failure";
export const CHECK_STATES: CheckState[] = ["pending", "success", "failure"];

/** How the branches are coloured: each its own colour, or the colour of its kind of branch. */
export type BranchColouring = "own" | "kinds";
/** The kinds of branch Tributary starts with, whose colours follow the theme until you pick your own. */
export type KindPreset = "features" | "fixes" | "releases";

/**
 * A kind of branch: the names it takes ("feature/*" is any name starting "feature/"; any
 * case), and its colour.
 */
export interface BranchKind {
  name: string;
  patterns: string[];
  /** `#rrggbb` in light and dark themes alike, or null for the theme's. */
  colour: string | null;
  preset?: KindPreset;
}

export const DEFAULT_KINDS: BranchKind[] = [
  { name: "Features", patterns: ["feature/*", "feat/*"], colour: null, preset: "features" },
  { name: "Fixes", patterns: ["fix/*", "bugfix/*", "hotfix/*"], colour: null, preset: "fixes" },
  { name: "Releases", patterns: ["release/*"], colour: null, preset: "releases" },
];

const DEFAULT_MAIN_NAMES = ["main", "master"];
export const MAX_KINDS = 12;
const MAX_NAMES = 20;

export interface Appearance {
  /** Dark, light, or whichever the system is. */
  theme: ThemeChoice;
  /** The theme used when it's dark, and when it's light: a built-in one's id, or one of yours'. */
  darkTheme: string;
  lightTheme: string;
  /** `#rrggbb`: the accent of Tributary's own two themes. */
  accent: string;
  /** The accents chosen for the other built-in themes, in place of their own (`#rrggbb`). */
  accents: Partial<Record<BuiltInId, string>>;
  /** The themes you made. */
  ownThemes: OwnTheme[];
  lanes: LaneChoice;
  /** Your own lane colours (`#rrggbb`), used with `lanes: "custom"` in both themes. */
  customLanes: string[];
  diffColors: DiffColors;
  curves: CurveStyle;
  nodes: GraphNodes;
  ciDots: CiDots;
  /**
   * Your own colours for checks (`#rrggbb`), in light and dark themes alike, for one that's
   * too close to a branch's: the theme's for any state without one.
   */
  checkColors: Partial<Record<CheckState, string>>;
  branchColours: BranchColouring;
  /** The main branch's names: its line has a colour no other branch takes. */
  mainNames: string[];
  /** `#rrggbb`, or null for the theme's. */
  mainColour: string | null;
  kinds: BranchKind[];
  /** Branches of no kind: `#rrggbb`, or null for the theme's. */
  otherColour: string | null;
  /** Branches of one kind side by side in shades of its colour, to tell them apart. */
  shades: boolean;
}

/** The setting it's kept in. */
export const APPEARANCE_KEY = "appearance";

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "dark",
  darkTheme: DEFAULT_THEMES.dark,
  lightTheme: DEFAULT_THEMES.light,
  accent: DEFAULT_ACCENT,
  accents: {},
  ownThemes: [],
  lanes: "vivid",
  customLanes: [],
  diffColors: "green-red",
  curves: "mixed",
  nodes: "authors",
  ciDots: "ringed",
  checkColors: {},
  branchColours: "own",
  mainNames: DEFAULT_MAIN_NAMES,
  mainColour: null,
  kinds: DEFAULT_KINDS,
  otherColour: null,
  shades: true,
};

/** Your own lane colours: from two to this many. */
export const MAX_CUSTOM_LANES = 16;

export function effectiveTheme(choice: ThemeChoice, systemDark: boolean): Theme {
  return choice === "system" ? (systemDark ? "dark" : "light") : choice;
}

/** The theme with this id among `own` and the built-in ones, if it's of this kind: the usual one if not. */
function themeOf(id: unknown, kind: Theme, own: OwnTheme[]): string {
  const yours = own.find((theme) => theme.id === id);
  const dark = yours ? ownIsDark(yours) : BUILT_IN.find((theme) => theme.id === id)?.dark;
  return dark === (kind === "dark") ? (id as string) : DEFAULT_THEMES[kind];
}

/** Older or edited settings, made whole. */
export function normalizeAppearance(value: Partial<Appearance> | null | undefined): Appearance {
  const theme = value?.theme === "light" || value?.theme === "system" ? value.theme : "dark";
  const yours = ownThemes(value?.ownThemes);
  const accents: Appearance["accents"] = {};
  for (const { id } of BUILT_IN) {
    const chosen = hex(value?.accents?.[id]);
    if (chosen && chosen !== accentOf(id)) accents[id] = chosen;
  }
  const customLanes = (Array.isArray(value?.customLanes) ? value.customLanes : [])
    .map((color) => (typeof color === "string" ? parseHex(color) : null))
    .filter((color): color is Rgb => color !== null)
    .map(toHex)
    .slice(0, MAX_CUSTOM_LANES);
  const lanes: LaneChoice =
    value?.lanes === "custom" ? (customLanes.length >= 2 ? "custom" : "vivid") : value?.lanes && value.lanes in LANE_PALETTES ? value.lanes : "vivid";
  const diffColors = value?.diffColors === "blue-orange" ? "blue-orange" : "green-red";
  const curves = value?.curves && CURVE_STYLES.includes(value.curves) ? value.curves : "mixed";
  const nodes = value?.nodes === "dots" ? "dots" : "authors";
  const ciDots = value?.ciDots && CI_DOTS.includes(value.ciDots) ? value.ciDots : "ringed";
  const checkColors: Partial<Record<CheckState, string>> = {};
  for (const state of CHECK_STATES) {
    const given = hex(value?.checkColors?.[state]);
    if (given) checkColors[state] = given;
  }
  const branchColours = value?.branchColours === "kinds" ? "kinds" : "own";
  const mainNames = Array.isArray(value?.mainNames) ? names(value.mainNames) : DEFAULT_MAIN_NAMES;
  const kinds = Array.isArray(value?.kinds)
    ? value.kinds
        .filter((kind): kind is BranchKind => typeof kind === "object" && kind !== null)
        .slice(0, MAX_KINDS)
        .map((kind) => ({
          name: typeof kind.name === "string" ? kind.name.slice(0, 40) : "",
          patterns: Array.isArray(kind.patterns) ? names(kind.patterns) : [],
          colour: hex(kind.colour),
          ...(kind.preset === "features" || kind.preset === "fixes" || kind.preset === "releases" ? { preset: kind.preset } : {}),
        }))
    : DEFAULT_KINDS;
  return {
    theme,
    darkTheme: themeOf(value?.darkTheme, "dark", yours),
    lightTheme: themeOf(value?.lightTheme, "light", yours),
    accent: hex(value?.accent) ?? DEFAULT_ACCENT,
    accents,
    ownThemes: yours,
    lanes,
    customLanes,
    diffColors,
    curves,
    nodes,
    ciDots,
    checkColors,
    branchColours,
    mainNames,
    mainColour: hex(value?.mainColour),
    kinds,
    otherColour: hex(value?.otherColour),
    shades: value?.shades !== false,
  };
}

/** Branch names (or patterns) as typed: trimmed, each once, and not too many. */
function names(value: unknown[]): string[] {
  const all = value.filter((name): name is string => typeof name === "string").map((name) => name.trim()).filter(Boolean);
  return [...new Set(all)].slice(0, MAX_NAMES);
}
