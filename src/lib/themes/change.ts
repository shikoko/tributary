// Choosing a theme, and changing one of yours: each takes the appearance settings and gives
// back new ones. Changing a colour of a built-in theme makes a copy of your own to change.
import { t } from "../../i18n";
import { CHECK_STATES, type Appearance, type DiffColors, type Theme } from "../appearance";
import { accentOf, builtIn, DEFAULT_THEMES } from "./builtIn";
import { readRole } from "./channels";
import { lowest, madeReadable } from "./follow";
import { chosenAccent, kindOf, lookOf, ownTheme, themeFor } from "./look";
import { MAX_OWN_THEMES, MAX_THEME_NAME } from "./own";
import { READ_ON } from "./roles";
import type { BuiltInId, MainColour, OwnTheme } from "./types";

/** A change to a theme of yours: the settings after it, and the theme that was changed (a new one, for a built-in theme). */
export interface Changed {
  appearance: Appearance;
  id: string;
}

const slot = (kind: Theme) => (kind === "dark" ? "darkTheme" : "lightTheme") satisfies keyof Appearance;

/** Use the theme with this id: now, or when following the system, whenever the system is light or dark as it is. */
export function chooseTheme(appearance: Appearance, id: string): Appearance {
  const kind = kindOf(appearance, id);
  return { ...appearance, theme: appearance.theme === "system" ? "system" : kind, [slot(kind)]: id };
}

/** Whether the theme with this id is in use: with the system's, both its light one and its dark one are. */
export function isChosen(appearance: Appearance, id: string): boolean {
  const kind = kindOf(appearance, id);
  return themeFor(appearance, kind) === id && (appearance.theme === "system" || appearance.theme === kind);
}

/** The accent of the theme used when the window is dark, or light. */
export const accentIn = (appearance: Appearance, theme: Theme) => lookOf(appearance, themeFor(appearance, theme)).roles["--accent"];

/** Change that accent: a theme of yours', or a built-in theme's in place of its own. */
export function pickAccent(appearance: Appearance, theme: Theme, colour: string): Appearance {
  const id = themeFor(appearance, theme);
  if (ownTheme(appearance, id)) return changeMain(appearance, id, "accent", colour).appearance;
  if (id === "tributary-dark" || id === "tributary-light") return { ...appearance, accent: colour };
  return { ...appearance, accents: { ...appearance.accents, [id]: colour } };
}

/**
 * What's chosen in Settings for every theme (the graph's colours, main's, the checks' and the
 * changed lines') is what shows, so a theme of yours sets its own colours for it aside. They're
 * kept: going back to the theme's in Settings brings them back.
 */
function setAside(appearance: Appearance, theme: Theme, roles: RegExp, aside: boolean): Appearance {
  const own = ownTheme(appearance, themeFor(appearance, theme));
  const those = Object.keys(own?.set ?? {}).filter((role) => roles.test(role));
  if (!own || those.length === 0) return appearance;
  return replace(appearance, { ...own, aside: [...own.aside.filter((role) => !those.includes(role)), ...(aside ? those : [])] });
}

/** The graph's palette: the theme's ("vivid"), another, or your own. */
export const pickLanes = (appearance: Appearance, theme: Theme, patch: Partial<Pick<Appearance, "lanes" | "customLanes">>): Appearance => {
  const next = { ...appearance, ...patch };
  return setAside(next, theme, /^--lane-\d+$/, next.lanes !== "vivid");
};
export const pickMainColour = (appearance: Appearance, theme: Theme, mainColour: string): Appearance => setAside({ ...appearance, mainColour }, theme, /^--lane-main$/, true);
export const pickDiffColours = (appearance: Appearance, theme: Theme, diffColors: DiffColors): Appearance =>
  setAside({ ...appearance, diffColors }, theme, /^--(added|removed)/, diffColors === "blue-orange");
/** The checks' colours: with none chosen, the theme's. */
export const pickCheckColours = (appearance: Appearance, theme: Theme, checkColors: Appearance["checkColors"]): Appearance =>
  CHECK_STATES.reduce((next, state) => setAside(next, theme, new RegExp(`^--(on-)?check-${state}$`), Boolean(checkColors[state])), { ...appearance, checkColors });

/** A name for a copy of `from` that no theme of yours has: "My Mocha", then "My Mocha 2". */
function freeName(appearance: Appearance, from: string): string {
  const name = t("themes.myName", { name: from }).slice(0, MAX_THEME_NAME - 3);
  const taken = new Set(appearance.ownThemes.map((theme) => theme.name));
  for (let count = 1; ; count++) {
    const next = count === 1 ? name : `${name} ${count}`;
    if (!taken.has(next)) return next;
  }
}

export const canAdd = (appearance: Appearance) => appearance.ownThemes.length < MAX_OWN_THEMES;

/** A copy of the theme with this id, to make your own, and use it. */
export function copyTheme(appearance: Appearance, id: string): Changed {
  if (!canAdd(appearance)) return { appearance, id };
  const from = ownTheme(appearance, id);
  let number = appearance.ownThemes.length + 1;
  while (ownTheme(appearance, `own-${number}`)) number++;
  // The accent you chose for a built-in theme comes with it.
  const start = from?.start ?? (id as BuiltInId);
  const accent = from ? undefined : chosenAccent(appearance, start);
  const theme: OwnTheme = {
    id: `own-${number}`,
    name: freeName(appearance, builtIn(start).name),
    start,
    main: from ? { ...from.main } : accent && accent !== accentOf(start) ? { accent } : {},
    set: from ? { ...from.set } : {},
    aside: from ? [...from.aside] : [],
  };
  return { appearance: chooseTheme({ ...appearance, ownThemes: [...appearance.ownThemes, theme] }, theme.id), id: theme.id };
}

/**
 * `theme` in place of the one with its id. One that turned from dark to light by it is used
 * when the window is light instead, and what it was made from takes its place among the dark ones.
 */
function replace(appearance: Appearance, theme: OwnTheme): Appearance {
  const before = kindOf(appearance, theme.id);
  const next = { ...appearance, ownThemes: appearance.ownThemes.map((own) => (own.id === theme.id ? theme : own)) };
  const after = kindOf(next, theme.id);
  if (before === after || themeFor(appearance, before) !== theme.id) return next;
  return chooseTheme({ ...next, [slot(before)]: standIn(theme, before) }, theme.id);
}

/** The theme to use in place of one of yours: the one it's made from, or the usual one if that isn't of this kind. */
const standIn = (theme: OwnTheme, kind: Theme) => ((builtIn(theme.start).dark ? "dark" : "light") === kind ? theme.start : DEFAULT_THEMES[kind]);

/** Change the theme with this id with `change`: a copy of it when it's a built-in one. */
function edit(appearance: Appearance, id: string, change: (theme: OwnTheme, appearance: Appearance) => OwnTheme): Changed {
  const to = ownTheme(appearance, id) ? { appearance, id } : copyTheme(appearance, id);
  const own = ownTheme(to.appearance, to.id);
  return own ? { appearance: replace(to.appearance, change(own, to.appearance)), id: to.id } : to;
}

const without = <T extends object>(from: T, key: keyof T): T => {
  const rest = { ...from };
  delete rest[key];
  return rest;
};

/** A theme with one colour set to `colour`, or (null) not set by it any more. */
const withColour = (theme: OwnTheme, role: string, colour: string | null): OwnTheme => ({
  ...theme,
  set: colour ? { ...theme.set, [role]: colour } : without(theme.set, role),
  aside: theme.aside.filter((name) => name !== role),
});

/** Change one colour, or (null) put it back to what the theme gives it. */
export const changeColour = (appearance: Appearance, id: string, role: string, colour: string | null): Changed => edit(appearance, id, (theme) => withColour(theme, role, colour));

/** Whether a theme of yours has its own colour for `role`, showing now. */
export const isChanged = (theme: OwnTheme | undefined, role: string) => theme !== undefined && role in theme.set && !theme.aside.includes(role);

/** Which role shows each main colour, set on its own: changing the main one lets go of it. */
const SHOWN_IN: Record<MainColour, string> = { background: "--bg", text: "--text", accent: "--accent", added: "--success", removed: "--danger", warnings: "--warning" };

/** Change a main colour, with those that follow it, or (null) put it back. */
export function changeMain(appearance: Appearance, id: string, main: MainColour, colour: string | null): Changed {
  return edit(appearance, id, (theme) => ({ ...withColour(theme, SHOWN_IN[main], null), main: colour ? { ...theme.main, [main]: colour } : without(theme.main, main) }));
}

/** All its colours back to those of the theme it's made from. */
export const putAllBack = (appearance: Appearance, id: string): Changed => edit(appearance, id, (theme) => ({ ...theme, main: {}, set: {}, aside: [] }));

export const renameTheme = (appearance: Appearance, id: string, name: string): Appearance => edit(appearance, id, (theme) => ({ ...theme, name: name.slice(0, MAX_THEME_NAME) })).appearance;

/** Without this theme of yours: where it was used, the one it's made from is. */
export function removeTheme(appearance: Appearance, id: string): Appearance {
  const theme = ownTheme(appearance, id);
  if (!theme) return appearance;
  const next = { ...appearance, ownThemes: appearance.ownThemes.filter((own) => own.id !== id) };
  if (next.darkTheme === id) next.darkTheme = standIn(theme, "dark");
  if (next.lightTheme === id) next.lightTheme = standIn(theme, "light");
  return next;
}

/** Follow the system's light and dark, or stay with what shows now. */
export const followSystem = (appearance: Appearance, on: boolean, now: Theme): Appearance => ({ ...appearance, theme: on ? "system" : now });

/** The text of a theme of yours that's hard to read on what's behind it, and wasn't in the theme it's made from. */
export function hardToRead(appearance: Appearance, id: string): string[] {
  const own = ownTheme(appearance, id);
  if (!own) return [];
  const { roles } = lookOf(appearance, id);
  const start = lookOf(appearance, own.start).roles;
  return Object.keys(READ_ON).filter((role) => {
    const reads = lowest(roles, role);
    return reads < 4.5 && reads < lowest(start, role) - 0.05;
  });
}

/** Make these colours readable, by the smallest change that does it. */
export function fixColours(appearance: Appearance, id: string, roles: string[]): Changed {
  const { roles: now } = lookOf(appearance, id);
  return edit(appearance, id, (theme) => roles.reduce((fixed, role) => withColour(fixed, role, madeReadable(now, role)), theme));
}

/** A colour of the theme with this id, as `#rrggbb`. */
export const colourOf = (appearance: Appearance, id: string, role: string) => readRole(lookOf(appearance, id).roles, role);
