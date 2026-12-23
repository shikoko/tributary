// Themes of your own: reading them back from the settings, which may be older or edited by hand.
import { parseHex, toHex } from "../colourMath";
import { builtInLook, isBuiltIn } from "./builtIn";
import { isDark } from "./follow";
import { MAIN_COLOURS, ROLES } from "./roles";
import type { MainColour, OwnTheme } from "./types";

/** As many themes of your own as can be made here. Importing settings can add more, and every one is kept. */
export const MAX_OWN_THEMES = 50;
export const MAX_THEME_NAME = 40;

export function hex(value: unknown): string | null {
  const rgb = typeof value === "string" ? parseHex(value) : null;
  return rgb ? toHex(rgb) : null;
}

/** The colours in `value` under the names in `allowed`. */
function colours(value: unknown, allowed: readonly string[]): Record<string, string> {
  if (typeof value !== "object" || value === null) return {};
  const found: Record<string, string> = {};
  for (const [name, given] of Object.entries(value)) {
    const colour = hex(given);
    if (colour && allowed.includes(name)) found[name] = colour;
  }
  return found;
}

const MAIN = MAIN_COLOURS.map((colour) => colour.id);

/** The themes of your own in `value`, each made whole; what isn't one is left out. */
export function ownThemes(value: unknown): OwnTheme[] {
  if (!Array.isArray(value)) return [];
  const themes: OwnTheme[] = [];
  for (const given of value as Partial<OwnTheme>[]) {
    if (typeof given !== "object" || given === null) continue;
    const { id, start } = given;
    if (typeof id !== "string" || !id || isBuiltIn(id) || typeof start !== "string" || !isBuiltIn(start)) continue;
    if (themes.some((theme) => theme.id === id)) continue;
    const set = colours(given.set, ROLES);
    themes.push({
      id,
      name: typeof given.name === "string" ? given.name.slice(0, MAX_THEME_NAME) : "",
      start,
      main: colours(given.main, MAIN) as Partial<Record<MainColour, string>>,
      set,
      aside: Array.isArray(given.aside) ? Object.keys(set).filter((role) => (given.aside as unknown[]).includes(role)) : [],
    });
  }
  return themes;
}

/** An id none of `themes` has. */
export function freeId(themes: OwnTheme[]): string {
  let number = themes.length + 1;
  while (themes.some((theme) => theme.id === `own-${number}`)) number++;
  return `own-${number}`;
}

/** `name`, or if one of `themes` has it, the first of "name 2", "name 3" that none has. */
export function unusedName(name: string, themes: OwnTheme[]): string {
  const taken = new Set(themes.map((theme) => theme.name));
  // "My Mocha 2" is followed by "My Mocha 3".
  const start = name.replace(/ \d{1,2}$/, "").slice(0, MAX_THEME_NAME - 4);
  let next = name;
  for (let count = 2; taken.has(next); count++) next = `${start} ${count}`;
  return next;
}

/** Whether a theme of yours is a dark one: by its background, whatever it started as. */
export function ownIsDark(theme: OwnTheme): boolean {
  return isDark(theme.set["--bg"] ?? theme.main.background ?? builtInLook(theme.start, undefined, "green-red").roles["--bg"]);
}
