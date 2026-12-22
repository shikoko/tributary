// Selecting several of your changed files, to stage, stash or discard them together: a range
// with Shift, one more or one less with Ctrl (⌘ on a Mac), as commits are in the history.
// Files are selected in one list at a time, Staged or Unstaged.
import type { FileChange } from "../api";
import type { TreeRow } from "./fileTree";
import { keyLetter } from "./keyLetter";
import type { SelectHow } from "./selection";

export type Side = "staged" | "unstaged";

/** A row in a list of files: a file, or a folder in the tree. */
export interface Place {
  key: string;
  /** The file's path, or those of everything in the folder. */
  paths: string[];
  /** An open folder: what's in it has rows of its own, under it. */
  open?: boolean;
}

export interface FileSelection {
  side: Side;
  /** The files selected; null until Ctrl or Shift selects some. */
  paths: ReadonlySet<string> | null;
  /** The row last clicked, where a range starts. */
  anchor: string | null;
}

export const NO_FILES: FileSelection = { side: "unstaged", paths: null, anchor: null };

/** A list's rows, from its files or, as a tree, from the tree's rows. */
export function placesOf(files: FileChange[], rows: TreeRow[] | null): Place[] {
  if (!rows) return files.map((file) => ({ key: file.path, paths: [file.path] }));
  return rows.map((row) => (row.kind === "file" ? { key: row.file.path, paths: [row.file.path] } : { key: folderKey(row.path), paths: inFolder(files, row.path).map((file) => file.path), open: row.open }));
}

/** A folder's row, told apart from a new folder that's listed as if it were a file. */
export const folderKey = (path: string) => `folder:${path}`;

/** The files under `folder`, all the way down (a new folder's own path ends in "/"). */
export const inFolder = (files: FileChange[], folder: string) => files.filter((file) => file.path.startsWith(`${folder}/`));

/**
 * The selection after a click on the row `key` of the `side` list, whose rows are `places`.
 * The file whose changes are shown there (`shown`) counts as selected until others are.
 */
export function pickFile(current: FileSelection, side: Side, places: Place[], key: string, how: SelectHow, shown: string | null): FileSelection {
  const at = places.findIndex((place) => place.key === key);
  if (at < 0 || !(how.extend || how.toggle)) return { side, paths: null, anchor: key };
  const here = current.side === side ? current : { ...NO_FILES, side };
  const first = here.paths === null && places.some((place) => place.key === shown) ? shown : null;
  if (how.extend) {
    const start = first ?? here.anchor;
    const from = places.findIndex((place) => place.key === start);
    if (from < 0) return { side, paths: new Set([...(how.toggle ? (here.paths ?? []) : []), ...places[at].paths]), anchor: key };
    // An open folder on the way adds nothing itself: some of what's in it can be past the end.
    const between = places.slice(Math.min(from, at), Math.max(from, at) + 1).filter((place) => !place.open || place === places[from] || place === places[at]);
    return { side, paths: new Set([...(how.toggle ? (here.paths ?? []) : []), ...between.flatMap((place) => place.paths)]), anchor: start };
  }
  const paths = new Set(here.paths ?? (first !== null && first !== key ? [first] : []));
  const all = places[at].paths.every((path) => paths.has(path));
  for (const path of places[at].paths) {
    if (all) paths.delete(path);
    else paths.add(path);
  }
  return { side, paths, anchor: key };
}

/** Every file in the list. */
export function pickAll(current: FileSelection, side: Side, places: Place[]): FileSelection {
  return { side, paths: new Set(places.flatMap((place) => place.paths)), anchor: current.side === side ? current.anchor : null };
}

/** The selection once the files in its list are `files`: those that left it aren't selected when they come back. */
export function stillListed(current: FileSelection, files: FileChange[]): FileSelection {
  if (!current.paths) return current;
  const listed = new Set(files.map((file) => file.path));
  const paths = [...current.paths].filter((path) => listed.has(path));
  if (paths.length === current.paths.size) return current;
  return { ...current, paths: paths.length > 0 ? new Set(paths) : null };
}

/** What can be done to several files at once, by key. */
export type FilesMode = "move" | "discard";

/** What a key pressed does to the files selected in the `side` list, if anything. */
export function filesModeForKey(event: Pick<KeyboardEvent, "key" | "code">, side: Side): FilesMode | null {
  const letter = keyLetter(event);
  if (letter === moveKey(side)) return "move";
  return letter === DISCARD_KEY ? "discard" : null;
}

/** The same keys as for lines chosen in a file's changes: S stages, U unstages and R discards. */
export const moveKey = (side: Side) => (side === "staged" ? "u" : "s");
export const DISCARD_KEY = "r";
