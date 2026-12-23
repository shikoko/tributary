// The Prune branches window's list (components/PruneDialog): which branches are in it, what's
// said about each, what's ticked at first and what's safe to tick all at once, and what's
// deleted in the end.
import type { BranchTip, PruneCandidate, PruneInfo, PullRequest } from "../api";
import { idleFor } from "./format";
import { requestNumber } from "./pullRequests";
import { t } from "../i18n";

/** Where a branch is deleted: here, or on the remote. */
export type Place = "here" | "there";

/** A branch in the list, with the open pull request it's the branch of. */
export interface PruneRow {
  candidate: PruneCandidate;
  request: PullRequest | undefined;
}

/** What "merged" is measured against, and the remote whose branches are listed too. */
export type Against = Pick<PruneInfo, "into" | "remote" | "shared">;

/** Something to know about a branch, on a chip: a warning, work that could be lost, or only a fact. */
export interface Fact {
  tone: "warning" | "unmerged" | "fact";
  text: string;
}

/** A tick, by the branch's name and the place it's deleted from. */
export const tickOf = (place: Place, name: string) => `${place}:${name}`;

/** The names of the branches never listed: protected ones, and those pinned in the sidebar, here or on the remote. */
export function keptNames(protectedNames: string[], pinned: string[], remotes: string[]): string[] {
  const prefixes = ["refs/heads/", ...remotes.map((remote) => `refs/remotes/${remote}/`)];
  const pins = pinned.flatMap((ref) => prefixes.filter((prefix) => ref.startsWith(prefix)).map((prefix) => ref.slice(prefix.length)));
  return [...new Set([...protectedNames, ...pins])];
}

/** Whether deleting it there loses nothing and bothers nobody, as far as Tributary can tell. */
export function isSafe({ candidate, request }: PruneRow, place: Place): boolean {
  if (place === "here") return candidate.here?.merged ?? false;
  const there = candidate.there;
  // At the chosen branch's last commit, it may be one somebody only just made.
  return there !== null && there.merged && there.mine && !there.atTip && !request;
}

/** What to know about a branch before deleting it. */
export function factsOf({ candidate, request }: PruneRow, { into, remote, shared }: Against): Fact[] {
  const { here, there } = candidate;
  const facts: Fact[] = [];
  const base = into ?? "";
  if (request) facts.push({ tone: "warning", text: t("pruneDialog.requestIsStillOpen", { number: requestNumber(request) }) });
  if (there && !there.mine) facts.push({ tone: "warning", text: t("pruneDialog.lastCommitByAuthor", { author: there.author }) });
  const only = here ?? there;
  if (only && only.unmerged > 0) facts.push({ tone: "unmerged", text: t("pruneDialog.countCommitsNotInBase", { count: only.unmerged, base }) });
  if (here && there && shared && !there.merged) {
    if (there.id !== here.id) {
      facts.push({ tone: "unmerged", text: t("pruneDialog.countCommitsOnRemoteNotInBase", { count: there.unmerged, remote, base }) });
    } else if (here.merged) {
      facts.push({ tone: "warning", text: t("pruneDialog.notInRemoteBaseYet", { base: `${remote}/${base}` }) });
    }
  }
  if (there?.merged && there.atTip) facts.push({ tone: "fact", text: t("pruneDialog.sameCommitAsBase", { base }) });
  const copies = [here, there].filter((copy) => copy !== null);
  if (copies.every((copy) => copy.idle)) {
    facts.push({ tone: "fact", text: t("pruneDialog.noCommitsForIdlefor", { idleFor: idleFor(Math.max(...copies.map((copy) => copy.time))) }) });
  }
  return facts;
}

/** The list: without the `kept` branches, those with something to check first after the others. */
export function rowsOf(info: PruneInfo, kept: string[], requestOf: (name: string) => PullRequest | undefined): PruneRow[] {
  const rows = info.candidates
    .filter((candidate) => !kept.includes(candidate.name))
    .map((candidate) => ({ candidate, request: candidate.there ? requestOf(candidate.name) : undefined }));
  const toCheck = (row: PruneRow) => factsOf(row, info).some((fact) => fact.tone !== "fact");
  return [...rows.filter((row) => !toCheck(row)), ...rows.filter(toCheck)];
}

/** The rows a place has a branch in. */
const inPlace = (rows: PruneRow[], place: Place) => rows.filter((row) => row.candidate[place] !== null);

/** Every tick there is in one column, and the safe ones. */
export function column(rows: PruneRow[], place: Place): { all: string[]; safe: string[] } {
  const ticks = (some: PruneRow[]) => some.map((row) => tickOf(place, row.candidate.name));
  const all = inPlace(rows, place);
  return { all: ticks(all), safe: ticks(all.filter((row) => isSafe(row, place))) };
}

/**
 * The ticks once `candidates` are listed. One listed for the first time is ticked here when
 * it's merged, and never on the remote, where deleting it is for everyone; those in `listed`
 * already keep their ticks, or lack of them.
 */
export function ticksFor(candidates: PruneCandidate[], listed: ReadonlySet<string>, ticks: ReadonlySet<string>): Set<string> {
  const next = new Set<string>();
  for (const { name, here, there } of candidates) {
    const [local, remote] = [tickOf("here", name), tickOf("there", name)];
    if (here && (listed.has(name) ? ticks.has(local) : here.merged)) next.add(local);
    if (there && ticks.has(remote)) next.add(remote);
  }
  return next;
}

/**
 * The ticks after a click on a column's heading: all the safe ones too, or with those ticked
 * already (or none safe), none of the column's.
 */
export function ticksAfterHeading(rows: PruneRow[], place: Place, ticks: ReadonlySet<string>): Set<string> {
  const { all, safe } = column(rows, place);
  const next = new Set(ticks);
  if (safe.some((tick) => !ticks.has(tick))) safe.forEach((tick) => next.add(tick));
  else all.forEach((tick) => next.delete(tick));
  return next;
}

/** The branches ticked, as the action takes them. */
export function tipsOf(rows: PruneRow[], ticks: ReadonlySet<string>, remote: string | null): BranchTip[] {
  return rows.flatMap(({ candidate: { name, here, there, remote: follows, merge } }) => [
    ...(here && ticks.has(tickOf("here", name)) ? [{ name, id: here.id, remote: follows, merge }] : []),
    ...(there && remote && ticks.has(tickOf("there", name)) ? [{ name, id: there.id, onRemote: remote }] : []),
  ]);
}

/** What the button says: how many are deleted here, and how many from the remote. */
export function deleteLabel(tips: BranchTip[], remote: string | null): string {
  const there = tips.filter((tip) => tip.onRemote).length;
  const here = tips.length - there;
  if (there === 0) return t("pruneDialog.deleteCountBranches", { count: here });
  if (here === 0) return t("pruneDialog.deleteCountBranchesFromRemote", { count: there, remote });
  return t("pruneDialog.deleteHereAndFromRemote", { here, there, remote });
}

/** What to say under the list about the ticked ones: commits that aren't merged, and open pull requests. */
export function warningsFor(rows: PruneRow[], ticks: ReadonlySet<string>, { into, remote }: Against): string[] {
  const ticked = (row: PruneRow, place: Place) => ticks.has(tickOf(place, row.candidate.name));
  const unmerged = rows.filter((row) => {
    const { here, there } = row.candidate;
    // On the remote, one that's only not pushed as merged yet has its commits here.
    const waiting = here?.merged && there?.id === here.id;
    return (ticked(row, "here") && here!.unmerged > 0) || (ticked(row, "there") && there!.unmerged > 0 && !waiting);
  });
  const open = rows.filter((row) => row.request && ticked(row, "there"));
  const names = (some: PruneRow[]) => some.map((row) => row.candidate.name).join(", ");
  return [
    ...(unmerged.length > 0 ? [t("pruneDialog.namesHaveCommitsNotInBase", { count: unmerged.length, names: names(unmerged), base: into ?? "" })] : []),
    ...(open.length > 0
      ? [t("pruneDialog.openRequestsNeedTheirBranches", { count: open.length, numbers: open.map((row) => requestNumber(row.request!)).join(", "), names: names(open), remote })]
      : []),
  ];
}
