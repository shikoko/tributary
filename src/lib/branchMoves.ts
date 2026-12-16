// Moving a branch to another commit: what it would do, asked of git, and said in a few words
// for menus and for the question asked first when it leaves commits on no branch.
import { branchMove, type BranchMove, type MovePush } from "../api";
import { t } from "../i18n";

/** Answers are kept this long: a menu opened again soon after doesn't ask again. */
const KEEP_FOR = 30_000;
const known = new Map<string, { at: number; check: Promise<BranchMove> }>();

/**
 * What moving local branch `branch` to commit `to` would do. `at` is what the answer depends
 * on besides them (like where the branches are), so a move or a fetch asks again.
 */
export function checkMove(repo: string, branch: string, to: string, at: string): Promise<BranchMove> {
  const key = `${repo}\n${branch}\n${to}\n${at}`;
  const now = Date.now();
  const kept = known.get(key);
  if (kept && now - kept.at < KEEP_FOR) return kept.check;
  const check = branchMove(repo, branch, to);
  known.set(key, { at: now, check });
  // A failure isn't kept: the next look asks again.
  check.catch(() => known.delete(key));
  for (const [old, { at }] of known) if (now - at >= KEEP_FOR) known.delete(old);
  return check;
}

export type Said = { text: string; tone: "quiet" | "bad" };

/**
 * How far the branch goes, in a few words: "Forward 2 commits", "Back 3 commits", "Back 1
 * commit, then forward 2", or what it would leave on no branch, which matters most.
 */
export function describeMove(check: BranchMove): Said {
  const commits = (count: number) => t("count.commit", { count });
  if (check.left > 0) return { text: t("branchMoves.commitsWouldBeLeftOnNoBranch", { count: check.left }), tone: "bad" };
  if (check.back === 0 && check.forward === 0) return { text: t("branchMoves.alreadyHere"), tone: "quiet" };
  if (check.back === 0) return { text: t("branchMoves.forwardCommits", { commits: commits(check.forward) }), tone: "quiet" };
  if (check.forward === 0) return { text: t("branchMoves.backCommits", { commits: commits(check.back) }), tone: "quiet" };
  return { text: t("branchMoves.backCommitsThenForward", { commits: commits(check.back), forward: check.forward }), tone: "quiet" };
}

/** What pushing it there does to the remote branch: "origin/testing moves too", or what a force push takes off it. */
export function describePush(push: MovePush): Said {
  if (push.replaced === 0) return { text: t("branchMoves.nameMovesToo", { name: push.name }), tone: "quiet" };
  return { text: t("branchMoves.takesCommitsOffName", { commits: t("count.commit", { count: push.replaced }), name: push.name }), tone: "bad" };
}

/** The checked-out branch moved back, its files kept: the commits that come off it, whose changes stay. */
export function describeKeep(check: BranchMove, branch: string): Said {
  return { text: t("branchMoves.commitsComeOffBranch", { count: check.back, branch }), tone: "quiet" };
}

/** Whether moving needs asking first: commits would be on no branch, the branch is protected, or the push replaces commits. */
export function asksFirst(check: BranchMove, push: boolean, protectedBranch: boolean): boolean {
  return protectedBranch || check.left > 0 || (push && (check.push?.replaced ?? 0) > 0);
}
