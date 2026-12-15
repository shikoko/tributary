import type { CommitRow, RepoSnapshot } from "../api";
import { ancestors, countMissing } from "./graph";
import { remoteTips } from "./news";
import { labelledRows } from "./refs";
import { t } from "../i18n";

/** What a remote has of a branch, as it was at the last fetch. */
export type RemoteCopy =
  /** No branch of that name. */
  | { kind: "missing" }
  /** The same commit. */
  | { kind: "same" }
  /** Commits only here (`ahead`), and only there (`behind`). */
  | { kind: "apart"; ahead: number; behind: number }
  /** Its commit isn't among those loaded. */
  | { kind: "unknown" };

/** A remote a branch can be pushed to. */
export interface PushDestination {
  remote: string;
  /** Where Push sends the branch. */
  usual: boolean;
  /** What it has of the branch: its branch of the same name, or, for the usual remote, the one it pushes to. */
  copy: RemoteCopy;
}

type Refs = Pick<RepoSnapshot, "commits" | "unlisted" | "hiddenRefs">;

/** The remote a remote branch is on: "origin" for "origin/main" (the longest that fits, as remotes can have a slash). */
function remoteOf(name: string, remotes: string[]): string | null {
  return remotes.filter((remote) => name.startsWith(`${remote}/`)).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** The remote branch a local branch tracks ("origin/main"), from its label or, when it's hidden, from what's kept of it. */
export function upstreamOf(snapshot: Refs, branch: string): string | null {
  for (const row of labelledRows(snapshot)) {
    const ref = row.refs.find((ref) => ref.kind === "branch" && ref.name === branch);
    if (ref) return ref.upstream ?? null;
  }
  return snapshot.hiddenRefs.find((ref) => ref.kind === "branch" && ref.name === branch)?.upstream ?? null;
}

/**
 * The remote Push sends a branch to: the one set for it (or for every branch), else the one it
 * pulls from, else origin or the only remote. Null when that can't be told: several remotes,
 * none called origin, and the branch never pushed.
 */
export function usualRemote(snapshot: Refs & Pick<RepoSnapshot, "remotes" | "pushRemotes">, branch: string): string | null {
  const set = snapshot.pushRemotes[branch];
  if (set) return set;
  const upstream = upstreamOf(snapshot, branch);
  const pulls = upstream && remoteOf(upstream, snapshot.remotes);
  if (pulls) return pulls;
  if (snapshot.remotes.includes("origin")) return "origin";
  return snapshot.remotes.length === 1 ? snapshot.remotes[0] : null;
}

/**
 * Every remote `branch` (at `tip`) could be pushed to, the usual one first, with what each has
 * of it. Counted among the loaded commits.
 */
export function pushDestinations(
  snapshot: RepoSnapshot,
  byId: Map<string, CommitRow>,
  branch: string,
  tip: string | null,
): PushDestination[] {
  const usual = usualRemote(snapshot, branch);
  const upstream = upstreamOf(snapshot, branch);
  const tips = remoteTips(snapshot);
  const here = tip ? ancestors(tip, byId) : new Set<string>();
  const copyOf = (remote: string): RemoteCopy => {
    // Where Push sends it on its own remote: the branch it tracks, which may have another name.
    const name = upstream && remote === usual && remoteOf(upstream, snapshot.remotes) === remote ? upstream : `${remote}/${branch}`;
    const there = tips.get(name);
    if (!there) return { kind: "missing" };
    if (there === tip) return { kind: "same" };
    if (!tip || !byId.has(there)) return { kind: "unknown" };
    const theirs = ancestors(there, byId);
    return { kind: "apart", ahead: countMissing(here, theirs), behind: countMissing(theirs, here) };
  };
  const remotes = usual ? [usual, ...snapshot.remotes.filter((remote) => remote !== usual)] : snapshot.remotes;
  return remotes.map((remote) => ({ remote, usual: remote === usual, copy: copyOf(remote) }));
}

/** What a remote has of the branch, in a few words for a menu, or null when it isn't known. */
export function copyWords(copy: RemoteCopy): string | null {
  switch (copy.kind) {
    case "missing":
      return t("pushDestinations.doesntHaveItYet");
    case "same":
      return t("pushDestinations.alreadyHasIt");
    case "apart":
      if (copy.behind === 0) return t("pushDestinations.commitsToPush", { count: copy.ahead });
      if (copy.ahead === 0) return t("pushDestinations.alreadyHasItWithNewerCommits");
      return t("pushDestinations.hasCommitsYouDontHaveYet");
    case "unknown":
      return null;
  }
}

/** A destination's words in a list of every remote: the usual one says so. */
export function destinationWords(destination: PushDestination): string | null {
  const state = copyWords(destination.copy);
  if (!destination.usual) return state;
  return state ? t("pushDestinations.whereItUsuallyGoesState", { state }) : t("pushDestinations.whereItUsuallyGoes");
}
