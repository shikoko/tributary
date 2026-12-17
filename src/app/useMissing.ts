import { useCallback, useEffect, useMemo, useState } from "react";
import { missingCommits, type MissingCommits, type RepoSnapshot } from "../api";
import type { PickedMarks } from "../lib/picked";
import type { CompareSide } from "./useComparison";

/** List the commits `to` has that `from` doesn't. */
export interface MissingRequest {
  from: CompareSide;
  to: CompareSide;
}

/**
 * Where each branch, remote branch and the checked-out commit are, as one string: it changes
 * when one moves (a cherry-pick onto it, a pull or a fetch), which the missing commits are
 * asked for again on.
 */
export function branchTips(snapshot: RepoSnapshot | null | undefined): string {
  if (!snapshot) return "";
  const tips = [...snapshot.commits, ...snapshot.unlisted].flatMap((commit) =>
    commit.refs.filter((ref) => ref.kind === "branch" || ref.kind === "remote").map((ref) => `${ref.kind}:${ref.name}@${commit.id}`),
  );
  return [`HEAD@${snapshot.headCommit ?? ""}`, ...tips.sort()].join("\n");
}

function sameResult(a: MissingCommits | null, b: MissingCommits) {
  return a !== null && a.from === b.from && a.to === b.to && a.truncated === b.truncated && a.ids.join() === b.ids.join() && a.picked.join() === b.picked.join();
}

/**
 * The commits one side of a comparison has that the other doesn't, shown on their own in the
 * history (Compare's "Show … in the history"), with the ones the other side already has a
 * cherry-picked copy of. Each side is read by its branch's name, where there is one, and
 * asked for again when a branch moves (`tips`), so a commit just cherry-picked shows as
 * picked. While they're asked for again, the last answer stays.
 */
export function useMissing(repoPath: string | null, tips: string) {
  const [request, setRequest] = useState<MissingRequest | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; result: MissingCommits | null; error: string | null } | null>(null);
  const key = request && repoPath ? JSON.stringify([repoPath, request.from.id, request.from.label, request.to.id, request.to.label]) : null;

  useEffect(() => {
    if (!request || !repoPath || !key) return;
    let live = true;
    missingCommits(repoPath, request.from.id, request.from.label, request.to.id, request.to.label)
      .then((result) => live && setLoaded((was) => (was?.key === key && sameResult(was.result, result) ? was : { key, result, error: null })))
      .catch((e) => live && setLoaded({ key, result: null, error: String(e) }));
    return () => {
      live = false;
    };
    // `key` covers the request; `tips` asks again when a branch moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tips]);

  const shown = loaded && loaded.key === key ? loaded : null;
  const result = shown?.result ?? null;
  const within = useMemo(() => (result ? new Set(result.ids) : null), [result]);
  const picked = useMemo<PickedMarks | null>(() => (result && request ? { onto: request.from.label, ids: new Set(result.picked) } : null), [result, request]);
  /** The commits to load on their own, in an order that stays the same (none while they're looked for, or when there are none). */
  const onlyIds = useMemo(() => (result ? [...result.ids].sort() : []), [result]);
  const close = useCallback(() => setRequest(null), []);

  return {
    request,
    /** The missing commits, newest first; null while they're looked for. */
    ids: result?.ids ?? null,
    /** The same, as a set, to keep a search to them. */
    within,
    picked,
    onlyIds,
    truncated: result?.truncated ?? false,
    error: shown?.error ?? null,
    /** Whether `request` is the comparison of `from` and `to` shown. */
    showing: (from: CompareSide, to: CompareSide) => request !== null && request.from.id === from.id && request.to.id === to.id && request.from.label === from.label && request.to.label === to.label,
    show: setRequest,
    close,
  };
}
export type Missing = ReturnType<typeof useMissing>;
