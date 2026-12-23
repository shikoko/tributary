// Bringing in themes made on another computer, or by someone else: they're added to the ones made on this one.
import type { Appearance } from "../appearance";
import { chooseTheme, type Changed } from "./change";
import { freeId, ownThemes, unusedName } from "./own";
import type { OwnTheme } from "./types";

const sorted = (colours: Record<string, string>) => Object.entries(colours).sort(([a], [b]) => (a < b ? -1 : 1));

/** A theme's colours, as text to compare. Its name doesn't count, nor which colours are set aside for now. */
const coloursOf = ({ start, main, set }: OwnTheme) => JSON.stringify([start, sorted(main), sorted(set)]);

/** The themes there are after bringing some in, and the id each of those has among them. */
export interface Merged {
  themes: OwnTheme[];
  ids: Map<string, string>;
}

/**
 * `here` with `others` added at the end. Every computer numbers its themes from 1, so two with
 * the same id needn't be the same theme: each gets an id of its own here. One with the same
 * colours as a theme that's here already is that theme, and one that only shares its name is
 * added as "My Mocha 2".
 */
export function mergeThemes(here: OwnTheme[], others: OwnTheme[]): Merged {
  const themes = [...here];
  const ids = new Map<string, string>();
  /** The themes that were here, until one brought in turns out to be the same. */
  const unmatched = new Set(here);
  for (const other of others) {
    const same = [...unmatched].filter((theme) => coloursOf(theme) === coloursOf(other));
    const match = same.find((theme) => theme.name === other.name) ?? same[0];
    if (match) {
      unmatched.delete(match);
      // What's set aside goes with the choices in Settings, which come from there too.
      themes[themes.indexOf(match)] = { ...match, aside: other.aside };
      ids.set(other.id, match.id);
      continue;
    }
    const added = { ...other, id: freeId(themes), name: other.name && unusedName(other.name, themes) };
    themes.push(added);
    ids.set(other.id, added.id);
  }
  return { themes, ids };
}

/** The appearance settings from another computer, with the themes made on this one (in `here`, its own settings) kept. */
export function importAppearance(here: unknown, imported: unknown): Partial<Appearance> {
  const from = (typeof imported === "object" && imported !== null ? imported : {}) as Partial<Appearance>;
  const { themes, ids } = mergeThemes(ownThemes((here as Partial<Appearance> | null)?.ownThemes), ownThemes(from.ownThemes));
  const next: Partial<Appearance> = { ...from, ownThemes: themes };
  for (const slot of ["darkTheme", "lightTheme"] as const) {
    const id = from[slot];
    if (id !== undefined) next[slot] = ids.get(id) ?? id;
  }
  return next;
}

/** The theme of yours with the same colours as `theme`, if there's one. */
export const sameTheme = (appearance: Appearance, theme: OwnTheme) => appearance.ownThemes.find((own) => coloursOf(own) === coloursOf(theme));

/** Add a theme someone shared to yours, and use it. One that's there already is used, not added again. */
export function addTheme(appearance: Appearance, theme: OwnTheme): Changed {
  const same = sameTheme(appearance, theme);
  if (same) return { appearance: chooseTheme(appearance, same.id), id: same.id };
  const { themes, ids } = mergeThemes(appearance.ownThemes, [theme]);
  const id = ids.get(theme.id)!;
  return { appearance: chooseTheme({ ...appearance, ownThemes: themes }, id), id };
}
