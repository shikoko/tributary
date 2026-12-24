import type { CommitRow, ConflictedFile, DiffSource, FileChange, WorktreeStatus } from "../api";
import { shortId } from "./format";
import { t } from "../i18n";

/** A file's change to show: which file, and against what. */
export interface DiffTarget {
  file: FileChange;
  source: DiffSource;
  /** Like "In 1a2b3c4" or "Staged". */
  label: string;
  /** What's wrong in it, for a file with conflicts. */
  conflict?: ConflictedFile;
}

/** The commit a file's changes are from, among the list's commits, and the way to the one before or after it. */
export interface CommitSteps {
  commit: CommitRow;
  /** Its place in the list, from 0 (the newest). */
  position: number;
  /** How many commits the list has, and whether there are more not loaded yet. */
  total: number;
  more: boolean;
  /** The same file in the newer (-1) or older (1) commit, or else that commit's first file. */
  onStep: (delta: 1 | -1) => void;
}

/** Untracked folders ("dir/") are listed whole: there's no one file to show. */
const showable = (file: FileChange) => !file.path.endsWith("/");

/** The highlighted files first (like those in a highlighted file's history), keeping the order otherwise. */
export function highlightedFirst(files: FileChange[], isHighlighted?: (path: string) => boolean): FileChange[] {
  if (!isHighlighted) return files;
  const hit = (file: FileChange) => isHighlighted(file.path) || (file.oldPath !== null && isHighlighted(file.oldPath));
  return [...files.filter(hit), ...files.filter((file) => !hit(file))];
}

/** A commit's (or stash's) files, in the order they're listed. */
export function commitTargets(id: string, files: FileChange[], stash = false): DiffTarget[] {
  const label = stash ? t("diffTargets.inTheStash") : t("diffTargets.inSha", { sha: shortId(id) });
  return files.filter(showable).map((file) => ({ file, source: { kind: "commit", id }, label }));
}

/** The files that differ between two commits, from `from` to `to`; labelled like "main → feature". */
export function rangeTargets(from: string, to: string, files: FileChange[], label: string): DiffTarget[] {
  return files.filter(showable).map((file) => ({ file, source: { kind: "range", from, to }, label }));
}

/** Your changes in the order the panel lists them: conflicts, staged, then the rest. */
export function worktreeTargets(status: WorktreeStatus | null | undefined): DiffTarget[] {
  if (!status) return [];
  const conflicted = status.unstaged.filter((file) => file.status === "conflicted");
  const unstaged = status.unstaged.filter((file) => file.status !== "conflicted");
  const conflicts = new Map(status.conflicts.map((conflict) => [conflict.path, conflict]));
  return [
    ...conflicted.filter(showable).map((file) => ({ file, source: { kind: "unstaged" } as DiffSource, label: t("diffTargets.conflicted"), conflict: conflicts.get(file.path) })),
    ...status.staged.filter(showable).map((file) => ({ file, source: { kind: "staged" } as DiffSource, label: t("diffTargets.staged") })),
    ...unstaged.filter(showable).map((file) => ({ file, source: { kind: "unstaged" } as DiffSource, label: file.status === "untracked" ? t("diffTargets.newNotStaged") : t("diffTargets.notStaged") })),
  ];
}

/** The file to fix after the one at `path`: the next one with conflicts, or else the first; null when it's the only one. */
export function nextConflict(targets: DiffTarget[], path: string): DiffTarget | null {
  const others = targets.filter((target) => target.conflict && target.file.path !== path);
  return others.find((target) => target.file.path > path) ?? others[0] ?? null;
}

/**
 * What to show once the conflicted file at `path` was being shown and has changed: the next
 * file to fix, "allFixed" when it was the last one of what's `going` on (a merge, a rebase…),
 * or null when it isn't fixed, or there's nothing after it.
 */
export function afterConflict(status: WorktreeStatus | null | undefined, going: boolean, path: string): DiffTarget | "allFixed" | null {
  const targets = worktreeTargets(status);
  if (targets.some((target) => target.conflict && target.file.path === path)) return null;
  return nextConflict(targets, path) ?? (going && status?.conflicts.length ? "allFixed" : null);
}

const sameSource = (a: DiffSource, b: DiffSource) =>
  a.kind === "commit"
    ? b.kind === "commit" && a.id === b.id
    : a.kind === "range"
      ? b.kind === "range" && a.from === b.from && a.to === b.to
      : a.kind === "conflict"
        ? b.kind === "conflict" && a.from === b.from && a.to === b.to
        : a.kind === b.kind;

/**
 * Where `path` (shown from `source`) is among `targets`. A file you just staged or unstaged
 * is found on its other side, so the view follows it; -1 once it's gone.
 */
export function findTarget(targets: DiffTarget[], source: DiffSource, path: string): number {
  const exact = targets.findIndex((target) => target.file.path === path && sameSource(target.source, source));
  return exact >= 0 ? exact : targets.findIndex((target) => target.file.path === path);
}

/** The file whose changes are shown, and against what. */
export interface ShownDiff {
  source: DiffSource;
  path: string;
}

/** Whether a file in a list (from `source`) is the one being shown. */
export function isShown(shown: ShownDiff | null, source: DiffSource, path: string): boolean {
  return shown !== null && shown.path === path && sameSource(shown.source, source);
}
