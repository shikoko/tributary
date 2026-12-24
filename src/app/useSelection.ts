import { useCallback, useMemo, useRef, useState } from "react";
import type { RepoSnapshot } from "../api";
import { firstCommit, keptCommit, selectCommit, type SelectHow } from "../lib/selection";
import type { LoadMode } from "./useRepository";

/** The selected commit (shown in the details panel), or several selected commits. */
export function useSelection(snapshot: RepoSnapshot | null) {
  const commits = snapshot?.commits;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** When several commits are selected: all of them, in the order they were added. */
  const [selection, setSelection] = useState<string[] | null>(null);
  /** Goes up each time a commit is picked, for the list to bring it into view, even the one that was selected. */
  const [picks, setPicks] = useState(0);
  /** Where a shift-click selection starts. */
  const anchor = useRef<string | null>(null);
  /** What's listed and selected now, for the next load to compare with. */
  const shown = useRef({ snapshot, selection });
  shown.current = { snapshot, selection };

  const indexById = useMemo(() => new Map((commits ?? []).map((commit, index) => [commit.id, index])), [commits]);
  const byId = useMemo(() => new Map((commits ?? []).map((commit) => [commit.id, commit])), [commits]);
  const selectedIndex = selectedId ? indexById.get(selectedId) : undefined;
  const selected = selectedIndex !== undefined ? commits?.[selectedIndex] : undefined;
  const selectedIds = useMemo(() => (selection ? new Set(selection) : null), [selection]);
  /** The selected commits in list order, newest first. */
  const selectedCommits = useMemo(
    () => (selection && commits ? commits.filter((commit) => selection.includes(commit.id)) : []),
    [selection, commits],
  );

  /** Select a commit: alone, a range from the last one (shift), or adding / removing it (⌘ or Ctrl). */
  const select = useCallback(
    (id: string | null, how: SelectHow = {}) => {
      const next = selectCommit({ selectedId, ids: selection, anchor: anchor.current }, id, how, commits ?? [], indexById);
      anchor.current = next.anchor;
      setSelectedId(next.selectedId);
      setSelection(next.ids);
      setPicks((count) => count + 1);
    },
    [commits, indexById, selectedId, selection],
  );

  /**
   * The repository was (re)loaded: keep what's selected, or what's nearest to it when it went
   * (keptCommit). The list doesn't scroll to it. When opening, the checked-out commit.
   */
  const keep = useCallback((next: RepoSnapshot, mode: LoadMode) => {
    if (mode === "open") {
      setSelectedId(firstCommit(next));
      setSelection(null);
      return;
    }
    const before = shown.current;
    const listed = (id: string) => next.commits.some((commit) => commit.id === id);
    const still = before.selection?.filter(listed) ?? [];
    // Of several, the one shown went: the last one added that's left.
    setSelectedId((current) => (current && still.length > 0 && !listed(current) ? still[still.length - 1] : keptCommit(current, before.snapshot, next)));
    setSelection(still.length > 1 ? still : null);
  }, []);

  /** Select `ids` together (newest first, as listed): the first is the one shown. */
  const selectAll = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    anchor.current = ids[0];
    setSelectedId(ids[0]);
    setSelection(ids.length > 1 ? ids : null);
    setPicks((count) => count + 1);
  }, []);

  /** Esc: drop a multiple selection, or else close the details. */
  const clearStep = () => (selection ? setSelection(null) : setSelectedId(null));

  const clear = useCallback(() => {
    setSelectedId(null);
    setSelection(null);
  }, []);

  return {
    selectedId,
    /** Select a commit without bringing it into view, as the list was left. */
    setSelectedId,
    picks,
    selectedIndex,
    selected,
    selectedIds,
    selectedCommits,
    /** More than one commit is selected. */
    multi: selectedCommits.length > 1,
    indexById,
    byId,
    select,
    selectAll,
    keep,
    clear,
    clearStep,
    dropMultiple: () => setSelection(null),
  };
}

export type Selection = ReturnType<typeof useSelection>;
