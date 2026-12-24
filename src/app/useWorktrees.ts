import { useEffect, useState } from "react";
import { worktrees, type RepoSnapshot, type Worktree } from "../api";
import { whileCurrent } from "../lib/whileCurrent";

/** The open repository's working trees, read again whenever the repository is reloaded. */
export function useWorktrees(snapshot: RepoSnapshot | null): Worktree[] {
  const [found, setFound] = useState<{ path: string; list: Worktree[] } | null>(null);
  const path = snapshot && !snapshot.bare ? snapshot.path : null;
  useEffect(() => {
    if (!path) return;
    return whileCurrent(worktrees(path), (list) => setFound({ path, list }), () => setFound({ path, list: [] }));
  }, [path, snapshot]);
  return found && found.path === path ? found.list : [];
}
