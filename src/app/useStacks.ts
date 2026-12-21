import { useEffect, useState } from "react";
import { branchStacks, type RepoSnapshot, type Stacked } from "../api";
import { labelledRows } from "../lib/refs";
import { whileCurrent } from "../lib/whileCurrent";

/**
 * Which local branches are built on other unmerged ones (stacked), by branch name. Asked
 * again when a branch moves.
 */
export function useStacks(snapshot: RepoSnapshot): Map<string, Stacked> {
  const [stacks, setStacks] = useState<Map<string, Stacked>>(new Map());
  // Where each branch points: a new commit, a rebase or a fetch changes it.
  const signature = labelledRows(snapshot)
    .flatMap((commit) => commit.refs.filter((ref) => ref.kind === "branch").map((ref) => `${ref.name}@${commit.id}`))
    .join("\n");
  useEffect(() => {
    return whileCurrent(
      branchStacks(snapshot.path),
      (found) => setStacks(new Map(found.map((stacked) => [stacked.branch, stacked]))),
      () => setStacks(new Map()),
    );
    // The signature stands for where the branches are.
  }, [snapshot.path, signature]);
  return stacks;
}
