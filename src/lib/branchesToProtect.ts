// What the Protected branches settings list: the names protected in a repository, with what's
// known of each there, and the branches there are to protect.
import { sidebarLists } from "../components/sidebar/refTree";
import type { RepoSnapshot } from "../api";
import { labelledRows } from "./refs";

/** The branches a repository has, by name: a branch and its copies on remotes are one. */
export interface RepositoryBranches {
  /** Local branches (the checked-out one first), then the ones only on a remote, each by name. */
  names: string[];
  current: string | null;
  /** Every branch was read, so a name that isn't here isn't in the repository. */
  complete: boolean;
}

export function repositoryBranches(snapshot: Pick<RepoSnapshot, "commits" | "unlisted" | "hiddenRefs" | "truncated" | "firstParent" | "headBranch">): RepositoryBranches {
  const lists = sidebarLists(labelledRows(snapshot), snapshot.hiddenRefs);
  const names = new Set(lists.branches.map((branch) => branch.name));
  for (const [remote, branches] of lists.remotes)
    for (const { name } of branches) {
      const branch = name.slice(remote.length + 1);
      if (branch && branch !== "HEAD") names.add(branch);
    }
  return {
    names: [...names],
    current: snapshot.headBranch,
    // A branch whose last commit isn't loaded is in none of the lists: one further back than
    // what's loaded, or off the checked-out branch when only its own history is shown.
    complete: !snapshot.truncated && !snapshot.firstParent,
  };
}

/** A protected name, as its row says it. */
export interface ProtectedRow {
  name: string;
  current: boolean;
  /** There's no such branch in the repository (master, protected to begin with, say). */
  missing: boolean;
}

/** The protected names, each once: the checked-out branch, the others by name, and last the ones the repository doesn't have. */
export function protectedRows(names: string[], branches: RepositoryBranches): ProtectedRow[] {
  const rows = [...new Set(names)].map((name) => ({
    name,
    current: name === branches.current,
    // The checked-out branch is there even before its first commit.
    missing: branches.complete && name !== branches.current && !branches.names.includes(name),
  }));
  return rows.sort((a, b) => Number(b.current) - Number(a.current) || Number(a.missing) - Number(b.missing) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/**
 * What typing `words` finds to protect: the branches not protected yet with them in their
 * name, and what was typed itself when no branch is called exactly that (a branch to come, say).
 */
export function branchesToProtect(words: string, names: string[], branches: RepositoryBranches): { found: string[]; typed: string | null } {
  const typed = words.trim();
  const found = branches.names.filter((name) => !names.includes(name) && name.toLowerCase().includes(typed.toLowerCase()));
  return { found, typed: typed && !names.includes(typed) && !branches.names.includes(typed) ? typed : null };
}
