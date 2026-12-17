import { createContext } from "react";
import type { CommitRow } from "../api";

/**
 * While the list shows the commits a branch is missing (from Compare): the branch, and those
 * of the commits it already has a cherry-picked copy of, which the list greys out and marks.
 */
export interface PickedMarks {
  onto: string;
  ids: Set<string>;
}

export const PickedContext = createContext<PickedMarks | null>(null);

/** The listed commits a banner offers to select together, to cherry-pick or revert them. */
export interface Selectable {
  /** Newest first, as listed. */
  ids: string[];
  /** The branch the ones left out were cherry-picked onto already, if any were. */
  notIn: string | null;
  /** How many merge commits were left out: they can't be cherry-picked with the others. */
  merges: number;
}

/**
 * Of the loaded commits among `among` (those missing, or a search's matches): the ones to
 * select together, leaving out those `picked` onto the other branch already and merges.
 */
export function selectable(commits: CommitRow[], among: Set<string> | null, picked: PickedMarks | null): Selectable {
  const ids: string[] = [];
  let notIn: string | null = null;
  let merges = 0;
  for (const commit of commits) {
    if (commit.kind !== "commit" || !among?.has(commit.id)) continue;
    if (picked?.ids.has(commit.id)) notIn = picked.onto;
    else if (commit.parents.length > 1) merges++;
    else ids.push(commit.id);
  }
  return { ids, notIn, merges };
}
