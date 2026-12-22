import type { ConflictedFile, FileChange, WorktreeStatus } from "../api";
import { t } from "../i18n";
import { baseName } from "./paths";

/** A conflicted file (or a fixed one) in the list, with its change among yours. */
export interface ConflictRow {
  file: FileChange;
  conflict: ConflictedFile;
  /** Whether it has changes to show: a file fixed by keeping mine is as it was. */
  changed: boolean;
}

/** The files a merge or the like left in conflict: the ones still to fix, then the fixed ones. */
export function conflictRows(status: WorktreeStatus | null | undefined): ConflictRow[] {
  if (!status) return [];
  const unfixed = new Map(status.unstaged.filter((file) => file.status === "conflicted").map((file) => [file.path, file]));
  const staged = new Map(status.staged.map((file) => [file.path, file]));
  const rows = status.conflicts.map((conflict): ConflictRow => {
    const change = (conflict.fixed ? staged : unfixed).get(conflict.path);
    const file = change ?? { path: conflict.path, oldPath: null, status: conflict.fixed ? "modified" : "conflicted" };
    return { file, conflict, changed: change !== undefined };
  });
  return [...rows.filter((row) => !row.conflict.fixed), ...rows.filter((row) => row.conflict.fixed)];
}

/** How many files had conflicts, and how many of them are still to fix. */
export function countConflicts(status: WorktreeStatus | null | undefined): { total: number; left: number } {
  const conflicts = status?.conflicts ?? [];
  return { total: conflicts.length, left: conflicts.filter((conflict) => !conflict.fixed).length };
}

/** Whether a side deleted the file (or never had it): it's kept or deleted, not merged. */
export const isKeptOrDeleted = (conflict: ConflictedFile): boolean => conflict.kind !== "bothChanged";

/** What a side has of a file that's kept or deleted: whether it's still there. */
export function sideHasIt(conflict: ConflictedFile, side: "mine" | "theirs"): boolean {
  switch (conflict.kind) {
    case "bothChanged":
      return true;
    case "theirsDeleted":
    case "onlyMine":
      return side === "mine";
    case "mineDeleted":
    case "onlyTheirs":
      return side === "theirs";
    case "bothDeleted":
      return false;
  }
}

/** What's wrong in a file, or how it was fixed, in a few words. `soFar` is what's chosen in it and not saved. */
export function describeConflict(conflict: ConflictedFile, soFar?: { fixed: number; total: number }): string {
  if (conflict.fixed) {
    if (conflict.fixed === "deleted") return t("conflictedFiles.deletedIt");
    if (isKeptOrDeleted(conflict)) return t("conflictedFiles.keptTheFile");
    return { mine: t("conflictedFiles.keptMine"), theirs: t("conflictedFiles.tookTheirs"), edited: t("conflictedFiles.fixed") }[conflict.fixed];
  }
  switch (conflict.kind) {
    case "bothChanged":
      if (conflict.conflicts === null) return t("conflictedFiles.bothChangedIt");
      if (soFar && soFar.fixed > 0 && soFar.total === conflict.conflicts) {
        return soFar.fixed === soFar.total ? t("conflictList.notSavedYet") : t("conflictList.fixedOfTotalFixed", soFar);
      }
      return conflict.conflicts === 0 ? t("conflictedFiles.noConflictsLeft") : t("count.conflict", { count: conflict.conflicts });
    case "mineDeleted":
      return t("conflictedFiles.youDeletedIt");
    case "theirsDeleted":
      return t("conflictedFiles.theyDeletedIt");
    case "bothDeleted":
      return t("conflictedFiles.bothDeletedIt");
    case "onlyMine":
      return t("conflictedFiles.onlyYouHaveIt");
    case "onlyTheirs":
      return t("conflictedFiles.onlyTheyHaveIt");
  }
}

/** The names more than one of `paths` has, like "index.ts": their folders tell them apart. */
export function sharedNames(paths: string[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const name of paths.map(baseName)) {
    if (seen.has(name)) shared.add(name);
    seen.add(name);
  }
  return shared;
}
