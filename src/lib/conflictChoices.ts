// The choices made in conflicted files that aren't saved yet: kept while the app is open, so
// going to another file, or closing this one, doesn't lose them. Each is kept by its
// conflict's own lines, so it's still there when the file is read again, or when the conflict
// is put back after it was saved.
import { useCallback, useSyncExternalStore } from "react";
import type { Choice, Conflict } from "./conflicts";

export interface FileChoices {
  /** What each conflict is fixed with, by its key. */
  choices: Readonly<Record<string, Choice>>;
  /** What's being written for a conflict, by its key, while its box is open. */
  drafts: Readonly<Record<string, string>>;
  /** How many conflicts the file has, and how many are fixed. */
  total: number;
  fixed: number;
}

const NOTHING: FileChoices = { choices: {}, drafts: {}, total: 0, fixed: 0 };

let files: ReadonlyMap<string, FileChoices> = new Map();
const listeners = new Set<() => void>();

const fileKey = (repoPath: string, path: string) => `${repoPath}\0${path}`;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function replace(next: ReadonlyMap<string, FileChoices>) {
  files = next;
  for (const listener of listeners) listener();
}

/** Each conflict's key: its lines on both sides, and which one it is among those just like it. */
export function conflictKeys(conflicts: Conflict[]): string[] {
  const seen = new Map<string, number>();
  return conflicts.map(({ mine, theirs }) => {
    const lines = JSON.stringify([mine, theirs]);
    const nth = seen.get(lines) ?? 0;
    seen.set(lines, nth + 1);
    return `${nth}:${lines}`;
  });
}

/** Whether a conflict is fixed: something is chosen for it, and nothing is still being written. */
export const isFixed = (file: FileChoices, key: string): boolean => file.choices[key] !== undefined && file.drafts[key] === undefined;

/** Change what's kept for a file, whose conflicts have these `keys`. */
export function changeChoices(repoPath: string, path: string, keys: string[], change: (file: FileChoices) => Partial<Pick<FileChoices, "choices" | "drafts">>) {
  const key = fileKey(repoPath, path);
  const file = { ...(files.get(key) ?? NOTHING) };
  Object.assign(file, change(file));
  file.total = keys.length;
  file.fixed = keys.filter((conflict) => isFixed(file, conflict)).length;
  replace(new Map(files).set(key, file));
}

/** What's kept for a file. */
export const choicesFor = (repoPath: string, path: string): FileChoices => files.get(fileKey(repoPath, path)) ?? NOTHING;

export function useFileChoices(repoPath: string, path: string): FileChoices {
  return useSyncExternalStore(subscribe, () => choicesFor(repoPath, path));
}

/** How far a repository's files are, by their paths. */
export function useChoices(repoPath: string): (path: string) => FileChoices {
  const all = useSyncExternalStore(subscribe, () => files);
  return useCallback((path) => all.get(fileKey(repoPath, path)) ?? NOTHING, [all, repoPath]);
}

/** Let go of a repository's choices: its merge is over. */
export function forgetChoices(repoPath: string) {
  const kept = [...files].filter(([key]) => !key.startsWith(`${repoPath}\0`));
  if (kept.length < files.size) replace(new Map(kept));
}
