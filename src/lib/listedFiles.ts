// The files in the order their list shows them, for the views that go from one to the next.
import type { FileChange, FileSize } from "../api";
import { sortFiles, sortFor, type FileSort } from "./fileSort";
import { fileTreeRows } from "./fileTree";

export interface ListOrder {
  sort: FileSort;
  /** In Tree: the files of one folder after another. */
  tree: boolean;
}

/**
 * `files` as their list has them: `count` of them in the panel (Staged and Unstaged together),
 * and with `times`, when they last changed.
 */
export function listedFiles(files: FileChange[], { sort, tree }: ListOrder, sizes?: ReadonlyMap<string, FileSize>, count = files.length, times = false): FileChange[] {
  const order = sortFor(sort, count, times);
  if (!tree) return sortFiles(files, order, sizes);
  return fileTreeRows(files, new Set(), sizes, order).flatMap((row) => (row.kind === "file" ? [row.file] : []));
}
