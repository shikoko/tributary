import type { CommitRow } from "../api";
import type { Mentions, SearchResult } from "../api/generated";

/**
 * What the search box looks in: everything at once (with the results by kind beside the
 * history), or one kind: messages, authors, branches and tags, commit ids, files' paths, or
 * code.
 */
export type SearchMode = "everything" | "messages" | "authors" | "refs" | "hashes" | "files" | "code";

/** A ticket or issue id: a word and a number joined by a dash (`PROJ-123`), or # and a number (`#45`). */
const TICKET = /^(?:[A-Za-z][A-Za-z0-9_]*-\d+|#\d+)$/;

/**
 * A list of ticket or issue ids pasted into the search box, like "PROJ-12, PROJ-15" or
 * "#12 #15": two or more, separated by spaces, commas or semicolons, each once. A commit
 * matches when its message mentions any of them as a whole (`mentionsId`). Null for any
 * other search, which looks for the text as it is. As search.rs `id_list`.
 */
export function idList(query: string): string[] | null {
  const ids: string[] = [];
  for (const token of query.split(/[\s,;]+/).filter(Boolean)) {
    if (!TICKET.test(token)) return null;
    if (!ids.some((id) => id.toLowerCase() === token.toLowerCase())) ids.push(token);
  }
  return ids.length >= 2 ? ids : null;
}

/**
 * Whether `text` mentions id `id` as a whole, ignoring case: not as part of a longer one
 * (`PROJ-12` isn't in `PROJ-123`, `XPROJ-12` or `SUB-PROJ-12`). As search.rs `mentions`.
 */
export function mentionsId(text: string, id: string): boolean {
  const haystack = text.toLowerCase();
  const needle = id.toLowerCase();
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack[at - 1] ?? "";
    const after = haystack[at + needle.length] ?? "";
    if (!/[a-z0-9_-]/.test(before) && !/\d/.test(after)) return true;
  }
  return false;
}

/**
 * Pasted text for the search box, on one line: a list of ids copied from a column or a
 * page has one on each line, which a text box would run together.
 */
export function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/**
 * The search box's text after pasting `text` over `start`..`end`, or null when it has no
 * line breaks: a one-line input would drop them and run the lines' ids together.
 */
export function pasteOnOneLine(value: string, start: number, end: number, text: string): string | null {
  if (!/[\r\n]/.test(text)) return null;
  return value.slice(0, start) + oneLine(text) + value.slice(end);
}

/**
 * Indexes of the commits matching `query`: in the first line of the message, the
 * author's name or email, a branch or tag name, or (for hex queries) the start of the SHA.
 * A list of ids (`idList`) matches the messages that mention any of them.
 */
export function findMatches(commits: CommitRow[], query: string): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const list = idList(query);
  if (list) return commits.flatMap((commit, index) => (commit.kind !== "worktree" && list.some((id) => mentionsId(commit.summary, id)) ? [index] : []));
  const looksLikeSha = /^[0-9a-f]{4,64}$/.test(needle);
  const matches: number[] = [];
  commits.forEach((commit, index) => {
    if (commit.kind === "worktree") return;
    const hit =
      commit.summary.toLowerCase().includes(needle) ||
      commit.authorName.toLowerCase().includes(needle) ||
      commit.authorEmail.toLowerCase().includes(needle) ||
      commit.refs.some((ref) => ref.name.toLowerCase().includes(needle)) ||
      (looksLikeSha && commit.id.startsWith(needle));
    if (hit) matches.push(index);
  });
  return matches;
}

/** The ids of the commits at `indexes`. */
function idsAt(commits: CommitRow[], indexes: number[]): Set<string> {
  return new Set(indexes.map((index) => commits[index].id));
}

/**
 * The ids of every commit a search matches, loaded or not, or null while there's nothing to
 * show yet: no search, or git hasn't answered for one kind. Branches and tags (and for
 * everything, summaries, authors and ids too) are matched in `typed`, the loaded commits,
 * as you type; the rest are what git found: `found` for one kind, `everything` for all.
 */
export function matchingIds(
  mode: SearchMode,
  query: string,
  typed: CommitRow[] | undefined,
  found: Set<string> | null,
  everything: Set<string> | null,
): Set<string> | null {
  if (!typed || !query.trim()) return null;
  if (mode === "refs") return idsAt(typed, findRefMatches(typed, query));
  if (mode === "everything") {
    const quick = idsAt(typed, findMatches(typed, query));
    return everything ? new Set([...quick, ...everything]) : quick;
  }
  return found;
}

/**
 * The ids of a list search (`idList`) that none of the `matching` commits mention, in the
 * order they were given: git says which commits mention each.
 */
export function notMentioned(listed: Mentions[], matching: Set<string>): string[] {
  return listed.filter((each) => !each.commits.some((id) => matching.has(id))).map((each) => each.id);
}

/**
 * `result` with only the commits among `within` (while the list shows only some, like the
 * ones a branch is missing), or as it is without.
 */
export function resultWithin(result: SearchResult, within: Set<string> | null): SearchResult {
  if (!within) return result;
  return { ...result, ids: result.ids.filter((id) => within.has(id)), commits: result.commits.filter((commit) => within.has(commit.id)) };
}

/** The commits to load for "Only these commits": the matches, in an order that stays the same. */
export function idsToLoad(matching: Set<string> | null): string[] {
  return matching ? [...matching].sort() : [];
}

/**
 * The next of the sorted row `indexes` after row `from` (or before it, for `step` -1),
 * wrapping around at the ends. `from` -1 means nothing is selected.
 */
export function stepThrough(indexes: number[], from: number, step: 1 | -1): number | undefined {
  if (indexes.length === 0) return undefined;
  return step > 0
    ? (indexes.find((index) => index > from) ?? indexes[0])
    : ([...indexes].reverse().find((index) => index < from) ?? indexes[indexes.length - 1]);
}

/** Indexes of the commits with a branch or tag whose name contains `query`, ignoring case. */
export function findRefMatches(commits: CommitRow[], query: string): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return commits.flatMap((commit, index) => (commit.refs.some((ref) => ref.kind !== "stash" && ref.kind !== "head" && ref.name.toLowerCase().includes(needle)) ? [index] : []));
}

/** What a prefix typed in the search box (`author:`, `tag:`…) asks to search, and the rest. */
export function searchPrefix(text: string): { mode: "messages" | "authors" | "refs" | "hashes" | "files" | "code"; rest: string } | null {
  const match = /^\s*(message|msg|author|branch|tag|hash|sha|id|file|path|code):\s*(.*)$/i.exec(text);
  if (!match) return null;
  const kind = match[1].toLowerCase();
  const mode =
    kind === "message" || kind === "msg"
      ? "messages"
      : kind === "author"
        ? "authors"
        : kind === "branch" || kind === "tag"
          ? "refs"
          : kind === "hash" || kind === "sha" || kind === "id"
            ? "hashes"
            : kind === "file" || kind === "path"
              ? "files"
              : "code";
  return { mode, rest: match[2] };
}
