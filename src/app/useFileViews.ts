import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { prefetchLfs, WORKTREE_ID, type CommitRow, type DiffSource, type FileChange, type RepoSnapshot } from "../api";
import { forgetChoices } from "../lib/conflictChoices";
import { countConflicts } from "../lib/conflictedFiles";
import { afterConflict, commitTargets, findTarget, highlightedFirst, rangeTargets, worktreeTargets, type CommitSteps, type DiffTarget, type ShownDiff } from "../lib/diffTargets";
import type { CommitDetailsCache } from "./useCommitDetails";
import { useComparison } from "./useComparison";
import { useListedOrder } from "./useListedOrder";
import type { Highlight } from "./useHighlight";
import type { Selection } from "./useSelection";
import { whileCurrent } from "../lib/whileCurrent";

interface Options {
  snapshot: RepoSnapshot;
  selection: Selection;
  details: CommitDetailsCache;
  highlight: Highlight;
  byId: Map<string, CommitRow>;
  /** Close the other views over the commit list (team activity, a pull request). */
  closeOthers: () => void;
  /** An open pull request's files, whose changes open over it. */
  request: RequestRange | null;
}

/** An open pull request's files: changed from where it split (`base`) to its latest commit (`head`). */
export interface RequestRange {
  /** Changes with its commits: its diffs aren't shown for another. */
  key: string;
  base: string;
  head: string;
  files: FileChange[];
  /** What the changes are called in their header: its branch and the one it goes into, like "art/barber-v2 → main". */
  label: string;
}

/**
 * The views of files over the commit list: a file's changes (in a commit, your changes,
 * between two compared commits, or in an open pull request), and who changed each line.
 * Also the comparison of two commits or branches, whose files open in the changes.
 */
export function useFileViews({ snapshot, selection, details, highlight, byId, closeOthers, request }: Options) {
  // Two commits or branches compared, in the details panel instead of a commit.
  const comparing = useComparison(snapshot.path, selection.selectedId);
  const { request: compareRequest, comparison } = comparing;
  const compared = useMemo(
    () => (compareRequest && comparison?.base ? { ...compareRequest, ...comparison, base: comparison.base } : null),
    [compareRequest, comparison],
  );

  // The diff view: a file's changes in the selected commit, in your changes, or between two compared.
  const [diffAt, setDiffAt] = useState<(ShownDiff & { origin: string }) | null>(null);
  const compareOrigin = compared && comparing.key ? `compare:${comparing.key}` : null;
  const origin = compareOrigin ?? (selection.selected && !selection.multi ? selection.selectedId : null);
  // An open pull request's files: shown over it, whatever is selected under it.
  const requestOrigin = request ? `request:${request.key}` : null;
  const commitFiles = diffAt && diffAt.origin !== WORKTREE_ID ? details.cache.current.get(diffAt.origin)?.files : undefined;
  // What the file shown is one of: your changes, or the files between two commits, or a commit's.
  const inWorktree = diffAt?.origin === WORKTREE_ID;
  const range = useMemo(() => {
    if (!diffAt) return null;
    if (diffAt.origin === requestOrigin && request) return { from: request.base, to: request.head, files: request.files, label: request.label };
    if (diffAt.origin === compareOrigin && compared) return { from: compared.base, to: compared.to.id, files: compared.files, label: `${compared.from.label} → ${compared.to.label}` };
    return null;
  }, [diffAt, compareOrigin, compared, requestOrigin, request]);
  const {
    worktree: listedWorktree,
    files: listedFiles,
    listCommit,
  } = useListedOrder({
    repoPath: snapshot.path,
    worktree: inWorktree ? snapshot.worktree : null,
    source: range ? { kind: "range", from: range.from, to: range.to } : diffAt && !inWorktree ? { kind: "commit", id: diffAt.origin } : null,
    files: range?.files ?? commitFiles,
  });
  const diffTargets: DiffTarget[] = useMemo(() => {
    if (!diffAt) return [];
    if (diffAt.origin === WORKTREE_ID) return worktreeTargets(listedWorktree);
    if (range) return rangeTargets(range.from, range.to, listedFiles, range.label);
    return commitTargets(diffAt.origin, highlightedFirst(listedFiles, highlight.isHistoryFile), byId.get(diffAt.origin)?.kind === "stash");
  }, [diffAt, listedWorktree, range, listedFiles, highlight.isHistoryFile, byId]);
  const diffIndex = diffAt && (diffAt.origin === origin || diffAt.origin === requestOrigin) ? findTarget(diffTargets, diffAt.source, diffAt.path) : -1;
  const shownDiff = diffIndex >= 0 ? diffTargets[diffIndex] : null;
  // Every conflicted file is fixed: said in the changes' place, once the last one was.
  const [allFixed, setAllFixed] = useState(false);
  const conflicts = countConflicts(snapshot.worktree);
  const going = snapshot.operation !== null;
  // The conflicted file that was shown, to go on to the next one when it's fixed, however
  // that was: here, with a button in the list, or in a merge tool.
  const fixing = useRef<string | null>(null);
  // Before it's drawn, so the fixed file's changes don't show for a moment.
  useLayoutEffect(() => {
    const was = fixing.current;
    fixing.current = diffAt?.origin === WORKTREE_ID && shownDiff?.conflict ? diffAt.path : null;
    const open = (target: DiffTarget) => setDiffAt({ origin: WORKTREE_ID, source: target.source, path: target.file.path });
    if (allFixed) {
      const first = worktreeTargets(snapshot.worktree).find((target) => target.conflict);
      const here = origin === WORKTREE_ID && going && conflicts.total > 0;
      if (here && !first) return;
      // A conflict was put back, or the rebase stopped at the next commit.
      setAllFixed(false);
      if (here && first) open(first);
      return;
    }
    if (!diffAt) return;
    const next = was === diffAt.path && origin === WORKTREE_ID ? afterConflict(snapshot.worktree, going, was) : null;
    if (next === "allFixed") {
      setDiffAt(null);
      setAllFixed(true);
    } else if (next) open(next);
    // Another commit was selected, or the file isn't changed any more.
    else if (!shownDiff) setDiffAt(null);
  }, [diffAt, shownDiff, allFixed, snapshot.worktree, origin, going, conflicts.total]);

  // From a commit's file to the same file in the commit before or after it (the list's
  // commits, newest first), keeping the changes open: that commit is selected, and the
  // details follow. One without the file shows its first file; one with no files is passed.
  const commitRows = useMemo(() => snapshot.commits.filter((commit) => commit.kind === "commit"), [snapshot.commits]);
  const fromCommit = diffAt && shownDiff?.source.kind === "commit" && shownDiff.source.id === diffAt.origin ? diffAt.origin : null;
  const commitAt = useMemo(() => (fromCommit ? commitRows.findIndex((commit) => commit.id === fromCommit) : -1), [commitRows, fromCommit]);
  // The last step's direction: what's got ready next is the commit after it that way.
  const direction = useRef<1 | -1>(1);
  const stepping = useRef(0);
  const { select } = selection;
  const stepCommit = useCallback(
    async (delta: 1 | -1) => {
      if (commitAt < 0 || !diffAt) return;
      direction.current = delta;
      const step = ++stepping.current;
      for (let at = commitAt + delta; at >= 0 && at < commitRows.length; at += delta) {
        const commit = commitRows[at];
        const loaded = await details.load(commit.id).catch(() => null);
        const listed = loaded && (await listCommit(commit.id, loaded.files));
        // Stepped again, or away, meanwhile.
        if (step !== stepping.current || !listed) return;
        const targets = commitTargets(commit.id, highlightedFirst(listed, highlight.isHistoryFile));
        const target = targets.find((candidate) => candidate.file.path === diffAt.path) ?? targets[0];
        if (!target) continue;
        select(commit.id);
        setDiffAt({ origin: commit.id, source: target.source, path: target.file.path });
        return;
      }
    },
    [commitAt, commitRows, diffAt, details, listCommit, highlight.isHistoryFile, select],
  );
  const commitSteps: CommitSteps | null =
    commitAt >= 0 ? { commit: commitRows[commitAt], position: commitAt, total: commitRows.length, more: Boolean(snapshot.truncated), onStep: (delta) => void stepCommit(delta) } : null;

  // Got ready while a commit's file is shown: its Git LFS files, all at once, and the commit
  // after it (the way the last step went): its Git LFS files too, and the same file's changes.
  const [nearby, setNearby] = useState<DiffTarget[]>([]);
  const shownPath = shownDiff?.file.path;
  useEffect(() => {
    if (commitAt < 0 || !shownPath) return;
    prefetchLfs(snapshot.path, commitRows[commitAt].id);
    const next = commitRows[commitAt + direction.current];
    if (!next) return;
    return whileCurrent(
      details.load(next.id).then((loaded) => listCommit(next.id, loaded.files)),
      (listed) => {
        const targets = commitTargets(next.id, highlightedFirst(listed, highlight.isHistoryFile));
        const target = targets.find((candidate) => candidate.file.path === shownPath) ?? targets[0];
        setNearby(target ? [target] : []);
        prefetchLfs(snapshot.path, next.id);
      },
      () => {},
    );
  }, [commitAt, commitRows, shownPath, snapshot.path, details, listCommit, highlight.isHistoryFile]);

  // Who changed each line of a file: at a commit, or as it is in your working tree.
  const [blameAt, setBlameAt] = useState<{ path: string; at: string | null } | null>(null);

  const showChanges = (file: FileChange, source: DiffSource) => {
    setBlameAt(null);
    setAllFixed(false);
    closeOthers();
    if (origin) setDiffAt({ origin, source, path: file.path });
  };
  /** A file of the open pull request: its changes over the pull request, which stays open under them. */
  const showRequestChanges = (file: FileChange) => {
    if (!request || !requestOrigin) return;
    setBlameAt(null);
    setDiffAt({ origin: requestOrigin, source: { kind: "range", from: request.base, to: request.head }, path: file.path });
  };
  // The merge is over: what was chosen in its files and not saved goes with it.
  useEffect(() => {
    if (!going && conflicts.total === 0) forgetChoices(snapshot.path);
  }, [going, conflicts.total, snapshot.path]);

  /** The first of your files that still has conflicts, to fix it. */
  const fixConflicts = () => {
    const first = worktreeTargets(snapshot.worktree).find((target) => target.conflict);
    select(WORKTREE_ID);
    if (!first) return;
    setBlameAt(null);
    closeOthers();
    setDiffAt({ origin: WORKTREE_ID, source: first.source, path: first.file.path });
  };
  const showBlame = (path: string, source: DiffSource) => {
    setDiffAt(null);
    setAllFixed(false);
    closeOthers();
    setBlameAt({ path, at: source.kind === "commit" ? source.id : source.kind === "range" ? source.to : null });
  };
  const stepDiff = (index: number) => {
    const target = diffTargets[index];
    if (target && diffAt) setDiffAt({ origin: diffAt.origin, source: target.source, path: target.file.path });
  };
  const closeDiff = useCallback(() => {
    setDiffAt(null);
    setAllFixed(false);
  }, []);
  /** Your changes, from the first of what's staged: what a merge came to, once it's fixed. */
  const firstStaged = worktreeTargets(snapshot.worktree).find((target) => target.source.kind === "staged");
  const closeBlame = useCallback(() => setBlameAt(null), []);

  /** The changes shown are an open pull request's: over it, with a way back to it. */
  const overRequest = Boolean(shownDiff && diffAt && diffAt.origin === requestOrigin);
  return {
    comparing,
    compared,
    diffTargets,
    diffIndex,
    shownDiff,
    showChanges,
    showRequestChanges,
    fixConflicts,
    /** How many files were fixed, once they all are and the last one was open; null otherwise. */
    allFixed: allFixed ? conflicts.total : null,
    lookOver: firstStaged ? () => showChanges(firstStaged.file, firstStaged.source) : null,
    overRequest,
    stepDiff,
    closeDiff,
    commitSteps,
    nearby: commitSteps ? nearby : [],
    blameAt,
    showBlame,
    closeBlame,
  };
}

export type FileViews = ReturnType<typeof useFileViews>;
