// The order a list of changed files is in: by path, as git lists them, or by something else
// that's known about each file. It's chosen in the filter box over a long list, once for every
// list, as List or Tree is.
import type { FileChange, FileSize } from "../api";
import { FILTER_FROM } from "./fileFilter";
import { useStoredState } from "./settings";

export const FILE_ORDERS = ["path", "name", "size", "type", "status", "time"] as const;
export type FileOrder = (typeof FILE_ORDERS)[number];

export interface FileSort {
  by: FileOrder;
  /** The other way round from how it starts: Z to A, the smallest or the oldest first. */
  reversed: boolean;
}

export const BY_PATH: FileSort = { by: "path", reversed: false };

/** The order chosen for the lists of files, remembered. */
export function useFileSort() {
  return useStoredState<FileSort>("files.sort", BY_PATH);
}

export function isFileSort(value: unknown): value is FileSort {
  const sort = value as FileSort | null;
  return typeof sort === "object" && sort !== null && FILE_ORDERS.includes(sort.by) && typeof sort.reversed === "boolean";
}

/**
 * The order of a list of `count` files when `chosen` is the one picked: a list too short for the
 * filter box, where it's picked, stays by path, and so does one that can't be put in it. `times`:
 * the list says when its files last changed, which git doesn't keep for a commit's.
 */
export function sortFor(chosen: FileSort, count: number, times = false): FileSort {
  return count <= FILTER_FROM || (chosen.by === "time" && !times) ? BY_PATH : chosen;
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
/** By name as people read them: whatever the case, and 2 before 10. */
export const byName = (a: string, b: string) => collator.compare(a, b);

/** A file's name in its folder ("dir/" for an untracked folder, listed whole). */
export function nameOf(file: Pick<FileChange, "path">): string {
  const path = file.path.endsWith("/") ? file.path.slice(0, -1) : file.path;
  return path.slice(path.lastIndexOf("/") + 1);
}

/** What kind of file it is, by the end of its name: "umap". None for "Makefile" or ".gitignore". */
function typeOf(file: FileChange): string {
  const name = nameOf(file);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1) : "";
}

type Sizes = ReadonlyMap<string, FileSize>;

/** What's in the way of committing first, and what's gone last. */
const STATUSES: FileChange["status"][] = ["conflicted", "modified", "renamed", "copied", "added", "untracked", "deleted"];

/** How big a file is as its row says (a deleted one, how big it was), or when it last changed. */
function numberOf(file: FileChange, by: "size" | "time", sizes: Sizes): number | null {
  const size = sizes.get(file.path);
  return (by === "size" ? (size?.after ?? size?.before) : size?.changedAt) ?? null;
}

/** The biggest number first, or the smallest; what has none comes last either way. */
export function byNumber(a: number | null, b: number | null, reversed: boolean): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return reversed ? a - b : b - a;
}

/**
 * `files` in the order of `sort`, with those alike by name. By size or time, they stay as they
 * are until `sizes` says something about them.
 */
export function sortFiles(files: FileChange[], { by, reversed }: FileSort, sizes?: Sizes): FileChange[] {
  const way = reversed ? -1 : 1;
  const names = (a: FileChange, b: FileChange) => byName(nameOf(a), nameOf(b)) || byName(a.path, b.path);
  switch (by) {
    case "path":
      return reversed ? [...files].reverse() : files;
    case "name":
      return [...files].sort((a, b) => way * names(a, b));
    case "type":
      return [...files].sort((a, b) => way * byName(typeOf(a), typeOf(b)) || names(a, b));
    case "status":
      return [...files].sort((a, b) => way * (STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)) || names(a, b));
    default: {
      if (!sizes?.size) return files;
      const numbers = new Map(files.map((file) => [file, numberOf(file, by, sizes)]));
      return [...files].sort((a, b) => byNumber(numbers.get(a)!, numbers.get(b)!, reversed) || names(a, b));
    }
  }
}

/**
 * What a folder of the tree goes by among the others: how big its files are together, or the
 * time of the one that comes first in it.
 */
export function folderNumber(files: FileChange[], { by, reversed }: FileSort, sizes: Sizes): number | null {
  if (by === "size") return files.reduce((total, file) => total + (sizes.get(file.path)?.after ?? 0), 0);
  let first: number | null = null;
  for (const file of files) {
    const time = sizes.get(file.path)?.changedAt ?? null;
    if (byNumber(time, first, reversed) < 0) first = time;
  }
  return first;
}
