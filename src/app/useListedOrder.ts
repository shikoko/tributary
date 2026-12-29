import { useCallback, useMemo } from "react";
import type { DiffSource, FileChange, WorktreeStatus } from "../api";
import { useFilesLayout } from "../components/FilesLayoutSwitch";
import { readFileSizes, useFileSizes } from "../lib/fileSizes";
import { useFileSort } from "../lib/fileSort";
import { listedFiles, type ListOrder } from "../lib/listedFiles";

const STAGED: DiffSource = { kind: "staged" };
const UNSTAGED: DiffSource = { kind: "unstaged" };

interface Options {
  repoPath: string;
  /** Your changes, when the file shown is one of them. */
  worktree: WorktreeStatus | null;
  /** Or what it's from (a commit or a comparison), with every file that changed. */
  source: DiffSource | null;
  files: FileChange[] | undefined;
}

/**
 * The files the view of a file's changes goes through, in the order their list shows them: as
 * they're sorted there, and in Tree, folder by folder.
 */
export function useListedOrder({ repoPath, worktree, source, files }: Options) {
  const [layout] = useFilesLayout();
  const [sort] = useFileSort();
  const order: ListOrder = useMemo(() => ({ sort, tree: layout === "tree" }), [sort, layout]);
  // Sizes are only read here for an order that goes by them; the list has asked for the same.
  const numbered = sort.by === "size" || sort.by === "time";
  const staged = useFileSizes(repoPath, numbered && worktree ? STAGED : null, worktree?.staged)?.of;
  const unstaged = useFileSizes(repoPath, numbered && worktree ? UNSTAGED : null, worktree?.unstaged)?.of;
  const sizes = useFileSizes(repoPath, sort.by === "size" ? source : null, files)?.of;

  const listedWorktree = useMemo(() => {
    if (!worktree) return null;
    const count = worktree.staged.length + worktree.unstaged.length;
    // Files with conflicts have a list of their own, which stays by path.
    const conflicted = worktree.unstaged.filter((file) => file.status === "conflicted");
    const others = worktree.unstaged.filter((file) => file.status !== "conflicted");
    return { ...worktree, staged: listedFiles(worktree.staged, order, staged, count, true), unstaged: [...conflicted, ...listedFiles(others, order, unstaged, count, true)] };
  }, [worktree, order, staged, unstaged]);
  const listed = useMemo(() => (files ? listedFiles(files, order, sizes) : []), [files, order, sizes]);

  /** Another commit's files, once they can be put in order. */
  const listCommit = useCallback(
    async (id: string, files: FileChange[]) => {
      const sizes = order.sort.by === "size" ? await readFileSizes(repoPath, { kind: "commit", id }).catch(() => undefined) : undefined;
      return listedFiles(files, order, sizes);
    },
    [repoPath, order],
  );
  return { worktree: listedWorktree, files: listed, listCommit };
}
