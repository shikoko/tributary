import type { FileChange, FileSize } from "../api";
import { BY_PATH, byName, byNumber, folderNumber, sortFiles, type FileSort } from "./fileSort";

/** How many of a folder's files (all the way down) were added, changed or deleted. */
export interface ChangeCounts {
  added: number;
  changed: number;
  deleted: number;
}

/** A folder in the tree: its path from the top, the name it shows (a chain of folders joined: "Content/Props"), and what's in it. */
export interface FolderRow {
  kind: "folder";
  path: string;
  name: string;
  depth: number;
  open: boolean;
  counts: ChangeCounts;
  /** How big its changed files are together, as they are now; 0 while it isn't known. */
  bytes: number;
}

export interface FileRow {
  kind: "file";
  file: FileChange;
  depth: number;
}

export type TreeRow = FolderRow | FileRow;

export const isFolderRow = (row: TreeRow) => row.kind === "folder";

interface Folder {
  name: string;
  path: string;
  folders: Map<string, Folder>;
  files: FileChange[];
}

const folder = (name: string, path: string): Folder => ({ name, path, folders: new Map(), files: [] });

/** Added, changed or deleted, for the counts. */
function kind(status: FileChange["status"]): keyof ChangeCounts {
  if (status === "added" || status === "untracked") return "added";
  if (status === "deleted") return "deleted";
  return "changed";
}

function counts(of: Folder): ChangeCounts {
  const total: ChangeCounts = { added: 0, changed: 0, deleted: 0 };
  for (const file of of.files) total[kind(file.status)]++;
  for (const inner of of.folders.values()) {
    const sub = counts(inner);
    total.added += sub.added;
    total.changed += sub.changed;
    total.deleted += sub.deleted;
  }
  return total;
}

function bytesIn(of: Folder, sizes: ReadonlyMap<string, FileSize>): number {
  let total = 0;
  for (const file of of.files) total += sizes.get(file.path)?.after ?? 0;
  for (const inner of of.folders.values()) total += bytesIn(inner, sizes);
  return total;
}

/** A folder holding nothing but one other folder is shown as one, with the two names joined. */
function joined(of: Folder): Folder {
  let current = of;
  while (current.files.length === 0 && current.folders.size === 1) {
    const [only] = current.folders.values();
    current = { ...only, name: `${current.name}/${only.name}` };
  }
  return current;
}

/** Every file in the folder, all the way down. */
const filesIn = (of: Folder): FileChange[] => [...of.files, ...[...of.folders.values()].flatMap(filesIn)];

/** The folders in `of`, each as it's shown: by size or time in that order, else by name. */
function foldersIn(of: Folder, sort: FileSort, sizes: ReadonlyMap<string, FileSize> | undefined): Folder[] {
  const folders = [...of.folders.keys()].sort(byName).map((key) => joined(of.folders.get(key)!));
  if ((sort.by === "size" || sort.by === "time") && sizes?.size) {
    const numbers = new Map(folders.map((folder) => [folder, folderNumber(filesIn(folder), sort, sizes)]));
    return folders.sort((a, b) => byNumber(numbers.get(a)!, numbers.get(b)!, sort.reversed));
  }
  return sort.reversed && (sort.by === "path" || sort.by === "name") ? folders.reverse() : folders;
}

/**
 * `files` as a tree, in rows: each folder (folders first, then files, each in the order of
 * `sort`, or by name), then what's in it, unless it's in `closed` (by its path). A chain of folders with nothing else
 * in them is one row ("Content/Props"). Files at the top have no folder. `sizes` says how big
 * the files are, for the folders' totals.
 */
export function fileTreeRows(files: FileChange[], closed: ReadonlySet<string> = new Set(), sizes?: ReadonlyMap<string, FileSize>, sort: FileSort = BY_PATH): TreeRow[] {
  const top = folder("", "");
  for (const file of files) {
    const path = file.path.endsWith("/") ? file.path.slice(0, -1) : file.path;
    const parts = path.split("/");
    let at = top;
    for (const part of parts.slice(0, -1)) {
      const path = at.path ? `${at.path}/${part}` : part;
      let next = at.folders.get(part);
      if (!next) at.folders.set(part, (next = folder(part, path)));
      at = next;
    }
    at.files.push(file);
  }
  // In a folder, a file's path is its name. By size or time, files are by name until it's known.
  const unknown = (sort.by === "size" || sort.by === "time") && !sizes?.size;
  const inFolder: FileSort = sort.by === "path" || unknown ? { by: "name", reversed: sort.reversed && !unknown } : sort;
  const rows: TreeRow[] = [];
  const walk = (at: Folder, depth: number) => {
    for (const shown of foldersIn(at, sort, sizes)) {
      const open = !closed.has(shown.path);
      rows.push({ kind: "folder", path: shown.path, name: shown.name, depth, open, counts: counts(shown), bytes: sizes ? bytesIn(shown, sizes) : 0 });
      if (open) walk(shown, depth + 1);
    }
    for (const file of sortFiles(at.files, inFolder, sizes)) rows.push({ kind: "file", file, depth });
  };
  walk(top, 0);
  return rows;
}
