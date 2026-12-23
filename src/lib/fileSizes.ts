import { createContext, useEffect, useMemo, useState } from "react";
import { fileSizes, type DiffSource, type FileChange, type FileSize } from "../api";
import { useStoredState } from "./settings";
import { whileCurrent } from "./whileCurrent";

/** How big the files in a list are, as far as it's known. */
export interface FileSizes {
  /** By path. A submodule has none, nor a new folder listed whole. */
  of: ReadonlyMap<string, FileSize>;
  /** They're being read: a file without one may get one. */
  reading: boolean;
  /** Files this big (in bytes) stand out when Git LFS doesn't store them. */
  large: number;
}

/** The sizes the file list being drawn shows; null in a list that shows none. */
export const FileSizesShown = createContext<FileSizes | null>(null);

const NO_SIZES: ReadonlyMap<string, FileSize> = new Map();

/** Commits and comparisons never change: the last ones' sizes are kept, by repository and commits. */
const kept = new Map<string, ReadonlyMap<string, FileSize>>();
const KEPT = 50;

function keep(key: string, sizes: ReadonlyMap<string, FileSize>) {
  kept.delete(key);
  kept.set(key, sizes);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
}

/**
 * The sizes of the `files` that `source` changed; null without a source. The list doesn't wait
 * for them. Staged and unstaged files are read again for each new array of `files` (one comes
 * with every reading of the working tree), and have the sizes they had until then.
 */
export function useFileSizes(repoPath: string, source: DiffSource | null, files: readonly FileChange[] | undefined): FileSizes | null {
  const [largeMB] = useStoredState("files.largeMB", 10);
  const key = source && files ? `${repoPath}\n${JSON.stringify(source)}` : null;
  const fixed = source?.kind === "commit" || source?.kind === "range";
  const [read, setRead] = useState<{ key: string; files: readonly FileChange[] | null; of: ReadonlyMap<string, FileSize> } | null>(null);
  // What a fixed source changed is always the same, whichever array lists it.
  const listed = fixed ? null : (files ?? null);
  const known = key && fixed ? kept.get(key) : undefined;
  const nothing = files?.length === 0;
  useEffect(() => {
    if (!key || !source || known || nothing) return;
    return whileCurrent(
      fileSizes(repoPath, source, listed ?? []),
      (found) => {
        const of = new Map(Object.entries(found));
        if (fixed) keep(key, of);
        setRead({ key, files: listed, of });
      },
      // The files are still listed, without sizes.
      () => setRead({ key, files: listed, of: NO_SIZES }),
    );
    // The key stands for the source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, listed, known, nothing]);
  return useMemo(() => {
    if (!key) return null;
    const last = read?.key === key ? read : null;
    const reading = !known && !nothing && (!last || last.files !== listed);
    return { of: known ?? last?.of ?? NO_SIZES, reading, large: Math.max(1, largeMB) * 1_000_000 };
  }, [key, read, known, nothing, listed, largeMB]);
}

/** How big `files` are together, as they are now: deleted ones count for nothing. */
export function totalSize(files: readonly FileChange[], sizes: FileSizes | null): number {
  return sizes ? files.reduce((total, file) => total + (sizes.of.get(file.path)?.after ?? 0), 0) : 0;
}

/** A file too big for git that Git LFS doesn't store: it makes the repository slow for everyone. */
export function isLargeOutsideLfs(size: FileSize, large: number): boolean {
  return !size.lfs && size.after !== null && size.after >= large;
}
