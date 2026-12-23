// What the Prune branches tests share: branches that could be pruned, as the backend lists them.
import type { BranchCopy, PruneCandidate, PruneInfo, PullRequest } from "../api";

/** A branch's copy in one place: yours, merged, last committed to an hour ago. */
export const copy = (change: Partial<BranchCopy> = {}): BranchCopy => ({
  id: "a1",
  summary: "Save a quick note",
  time: Math.floor(Date.now() / 1000) - 3600,
  author: "Maya Chen",
  mine: true,
  merged: true,
  unmerged: 0,
  atTip: false,
  idle: false,
  ...change,
});

/** Its commits aren't all in the branch chosen. */
export const unmerged = (count: number, change: Partial<BranchCopy> = {}) => copy({ merged: false, unmerged: count, ...change });

/** A branch by name, `here`, `there` (on the remote), or both. */
export const candidate = (name: string, places: { here?: BranchCopy; there?: BranchCopy; gone?: boolean }): PruneCandidate => ({
  name,
  here: places.here ?? null,
  there: places.there ?? null,
  gone: places.gone ?? false,
  remote: places.here && (places.there || places.gone) ? "origin" : null,
  merge: places.here && (places.there || places.gone) ? `refs/heads/${name}` : null,
});

export const listing = (candidates: PruneCandidate[], change: Partial<PruneInfo> = {}): PruneInfo => ({
  into: "main",
  choices: ["main", "develop", "feature/export"],
  remote: "origin",
  shared: true,
  candidates,
  ...change,
});

export const request = (branch: string, number = 31, change: Partial<PullRequest> = {}): PullRequest => ({
  number,
  title: "Open notes without a connection",
  url: `https://github.com/acme-studio/notebook/pull/${number}`,
  remote: "origin",
  branch,
  draft: false,
  author: "maya",
  checks: null,
  forge: "github",
  ...change,
});
