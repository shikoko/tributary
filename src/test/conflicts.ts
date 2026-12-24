// Conflicted files, for tests of the list of them and the views that fix them.
import type { ConflictedFile, FileChange, WorktreeStatus } from "../api";

export const conflict = (path: string, more: Partial<ConflictedFile> = {}): ConflictedFile => ({ path, kind: "bothChanged", conflicts: null, fixed: null, ...more });

export const change = (path: string, status: FileChange["status"]): FileChange => ({ path, oldPath: null, status });

/**
 * Your changes while a merge is stopped: `conflicts`, and `staged` files that merged cleanly.
 * A fixed file is staged, unless it was fixed by keeping mine.
 */
export function mergeStatus(conflicts: ConflictedFile[], staged: string[] = []): WorktreeStatus {
  return {
    staged: [...conflicts.filter((file) => file.fixed && file.fixed !== "mine").map((file) => change(file.path, file.fixed === "deleted" ? "deleted" : "modified")), ...staged.map((path) => change(path, "added"))],
    unstaged: conflicts.filter((file) => !file.fixed).map((file) => change(file.path, "conflicted")),
    conflicts,
  };
}
