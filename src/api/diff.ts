// What changed in a file: line by line, or (for pictures, sounds, videos, 3D models and other binary files) before and after.
import { invoke } from "./invoke";
import type { Blame, BlameCommit, BlameLine, ConflictSides, ConflictText, DiffLine, DiffSource, FileChange, FileDiff, FileSize, Hunk, Media, MediaKind, OneConflictSides, SideCommit, SubmoduleChange, WholeBecause } from "./generated";
export type { Blame, BlameCommit, BlameLine, ConflictSides, ConflictText, DiffLine, DiffSource, FileDiff, FileSize, Hunk, Media, MediaKind, OneConflictSides, SideCommit, SubmoduleChange, WholeBecause };

export function fileDiff(path: string, source: DiffSource, file: string, oldPath?: string, ignoreWhitespace = false): Promise<FileDiff> {
  return invoke("file_diff", { path, source, file, oldPath: oldPath ?? null, ignoreWhitespace });
}

/**
 * How big the files `source` changed are, before and after, by path. `files`: the ones with
 * staged or unstaged changes; a commit or a comparison knows its own.
 */
export function fileSizes(path: string, source: DiffSource, files: readonly FileChange[] = []): Promise<Record<string, FileSize>> {
  return invoke("file_sizes", { path, source, files: [...files] });
}

export function conflictText(path: string, file: string): Promise<ConflictText> {
  return invoke("conflict_text", { path, file });
}

/** Who changed a conflicted file on each side: the last commit there that did. */
export function conflictCommits(path: string, file: string): Promise<ConflictSides> {
  return invoke("conflict_sides", { path, file });
}

/** Who changed each line of `file` last: as it is now, or at commit `at`. */
export function blameFile(path: string, file: string, at?: string | null): Promise<Blame> {
  return invoke("blame_file", { path, file, at: at ?? null });
}

// The commits whose Git LFS files were asked for already: each is asked for once.
const lfsAsked = new Set<string>();

/**
 * Download a commit's Git LFS files that aren't here yet (as they are in it, and before it), all
 * at once, in the background: looking through its files then doesn't wait for each to download.
 */
export function prefetchLfs(path: string, commit: string): void {
  const key = `${path}\0${commit}`;
  if (lfsAsked.has(key)) return;
  lfsAsked.add(key);
  // A failure is left to opening the file, which downloads it then; it's asked for again next time.
  invoke("prefetch_lfs", { path, commit }).catch(() => lfsAsked.delete(key));
}
