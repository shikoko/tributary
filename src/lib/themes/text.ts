// A theme as text, to share: what's in a .tributary-theme file, and what Copy as text copies.
// It's JSON with names that can be read, so a theme can be pasted in a chat or an issue.
import { isBuiltIn } from "./builtIn";
import { ownThemes } from "./own";
import type { OwnTheme } from "./types";

/** The ending of a theme's file (src-tauri/src/theme_files.rs has it too). */
export const THEME_FILE = "tributary-theme";

/** Which way of writing themes this is: a higher number is a newer Tributary's. */
const FORMAT = 1;

/** The id of a theme that's read but isn't one of yours yet: none of yours has it ("own-1"…). */
export const SHARED_ID = "shared";

export const isThemeFile = (path: string) => path.toLowerCase().endsWith(`.${THEME_FILE}`);

/** A file's name without the ending: "My Mocha" for "My Mocha.tributary-theme". */
export const withoutEnding = (file: string) => file.replace(/\.[^.]+$/, "");

/** What a theme's file is called: its name, without what a file's name can't have. */
export function themeFileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, "-")
    .replace(/^[\s.]+|[\s.]+$/g, "")
    // Windows keeps these for devices, whatever their ending.
    .replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, "$1 theme");
  return `${safe || "Theme"}.${THEME_FILE}`;
}

/** The theme as text. Which colours are set aside for now is left out: that's about your settings, not the theme. */
export function themeText({ name, start, main, set }: OwnTheme): string {
  const colours = Object.fromEntries(Object.entries(set).map(([role, colour]) => [role.replace(/^--/, ""), colour]));
  return `${JSON.stringify({ tributaryTheme: FORMAT, name, startedFrom: start, main, colours }, null, 2)}\n`;
}

/** Why text wasn't read as a theme: it isn't one, or it needs a newer Tributary. */
export type ThemeProblem = "notATheme" | "newer";

/** The object in `text`, with or without words around it, or the ``` of a code block. */
function objectIn(text: string): Record<string, unknown> | null {
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  // Chats and mail turn straight quotes into curly ones.
  for (const attempt of [json, json.replace(/[“”„]/g, '"')]) {
    try {
      const value: unknown = JSON.parse(attempt);
      return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
    } catch {
      // Not as it is: the next.
    }
  }
  return null;
}

/** The theme in `text`, or why there's none. Colours that aren't, and names of none, are left out. */
export function readTheme(text: string): OwnTheme | ThemeProblem {
  const given = objectIn(text);
  if (typeof given?.tributaryTheme !== "number" || typeof given.startedFrom !== "string") return "notATheme";
  if (given.tributaryTheme > FORMAT || !isBuiltIn(given.startedFrom)) return "newer";
  const colours = typeof given.colours === "object" && given.colours !== null ? given.colours : {};
  const set = Object.fromEntries(Object.entries(colours).map(([role, colour]) => [`--${role}`, colour]));
  const [theme] = ownThemes([{ id: SHARED_ID, name: typeof given.name === "string" ? given.name.trim() : "", start: given.startedFrom, main: given.main, set }]);
  return theme ?? "notATheme";
}
