import type { CommitRow } from "../api";

/** How a click changes the selection: a range from the last one, or adding / removing one. */
export interface SelectHow {
  /** Shift: select everything between the last commit chosen and this one. */
  extend?: boolean;
  /** ⌘ or Ctrl: add this commit to the selection, or take it out. */
  toggle?: boolean;
}

export interface Selection {
  /** The commit (or uncommitted changes) shown in the details panel. */
  selectedId: string | null;
  /** Several commits, when more than one is selected. */
  ids: string[] | null;
  /** Where a shift-click range starts. */
  anchor: string | null;
}

/** The commits listed, newest first, and the one checked out. */
export interface Listed {
  commits: CommitRow[];
  headCommit: string | null;
}

/** The commit selected in a repository that's just been opened: the one checked out, or the newest. */
export function firstCommit({ commits, headCommit }: Listed): string | null {
  return commits.some((commit) => commit.id === headCommit) ? headCommit : (commits[0]?.id ?? null);
}

/**
 * The commit selected once the list has been loaded again (after a fetch, a branch deleted, a
 * file changed), when `id` was: still that one while it's listed, and none if none was. When it
 * went with its branch, the one after it, which is where it was in the list.
 */
export function keptCommit(id: string | null, before: Listed | null, next: Listed): string | null {
  // Nothing was selected as there was nothing to select, before the first commit.
  if (!id) return before?.commits.length ? null : firstCommit(next);
  if (next.commits.some((commit) => commit.id === id)) return id;
  const at = before ? before.commits.findIndex((commit) => commit.id === id) : -1;
  // Committed, amended or rebased, or changes that were discarded: what's checked out now.
  if (!before || at < 0 || before.headCommit !== next.headCommit || before.commits[at].kind === "worktree") return firstCommit(next);
  const listed = new Set(next.commits.map((commit) => commit.id));
  const left = (commits: CommitRow[]) => commits.find((commit) => listed.has(commit.id))?.id;
  return left(before.commits.slice(at + 1)) ?? left(before.commits.slice(0, at).reverse()) ?? firstCommit(next);
}

export const NO_SELECTION: Selection = { selectedId: null, ids: null, anchor: null };

/** The selection after choosing `id` (or nothing) in the list of `commits`. */
export function selectCommit(
  current: Selection,
  id: string | null,
  how: SelectHow,
  commits: CommitRow[],
  indexById: Map<string, number>,
): Selection {
  if (!id) return { ...current, selectedId: null, ids: null };
  const selectable = (commitId: string) => {
    const index = indexById.get(commitId);
    return index !== undefined && commits[index].kind !== "worktree";
  };
  const { anchor } = current;
  if (how.extend && anchor && anchor !== id && selectable(id) && selectable(anchor)) {
    const [from, to] = [indexById.get(anchor)!, indexById.get(id)!].sort((a, b) => a - b);
    const range = commits
      .slice(from, to + 1)
      .filter((commit) => commit.kind !== "worktree")
      .map((commit) => commit.id);
    return { selectedId: id, ids: range.length > 1 ? range : null, anchor };
  }
  if (how.toggle && selectable(id)) {
    const base = current.ids ?? (current.selectedId && selectable(current.selectedId) ? [current.selectedId] : []);
    const next = base.includes(id) ? base.filter((other) => other !== id) : [...base, id];
    return {
      selectedId: next.includes(id) ? id : (next[next.length - 1] ?? null),
      ids: next.length > 1 ? next : null,
      anchor: id,
    };
  }
  return { selectedId: id, ids: null, anchor: id };
}
