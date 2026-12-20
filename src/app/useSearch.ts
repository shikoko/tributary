import { useEffect, useMemo, useRef, useState } from "react";
import { searchCommits, searchOverview, type CommitRow } from "../api";
import type { Mentions, SearchOverview, SearchResult } from "../api/generated";
import { findMatches, findRefMatches, idList, idsToLoad, matchingIds, notMentioned, resultWithin, searchPrefix, stepThrough, type SearchMode } from "../lib/search";
import { useStoredState } from "../lib/settings";

export type { SearchMode };

/** How long typing has to pause before git is asked. */
const DEBOUNCE = 350;

/** What git found for everything at once: the overview, and the code (which comes later). */
export interface EverythingFound {
  overview: SearchOverview | null;
  code: SearchResult | null;
  error: string | null;
}

/**
 * Searching commits: matches are highlighted, and Enter / Shift+Enter move between them.
 * Branches and tags are searched among the loaded commits as you type; the other kinds in
 * every branch's whole history by git, and the loaded commits among them highlighted.
 * Everything searches all of them, and lists what it found by kind (SearchResults).
 *
 * With "Only these commits" on (remembered), the matches are loaded on their own instead
 * (`onlyIds`, which App loads, and `loadedOnly` says were): the others are hidden, not dimmed.
 *
 * A list of ticket ids (`idList`) finds the commits whose messages mention any of them, and
 * says which ids none do. `within`, when the list shows only some commits (the ones a
 * branch is missing, from Compare), keeps the matches to those.
 */
export function useSearch(
  commits: CommitRow[] | undefined,
  select: (id: string) => void,
  selectedIndex: number | undefined,
  repoPath: string | null,
  loadedOnly: string[] = [],
  within: Set<string> | null = null,
) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<SearchMode>("everything");
  const input = useRef<HTMLInputElement>(null);
  /** git's answer for a search of one kind. */
  const [found, setFound] = useState<{ key: string; ids: Set<string>; truncated: boolean; listed: Mentions[] | null; error: string | null } | null>(null);
  /** git's answers for everything at once. */
  const [everything, setEverything] = useState<{ key: string } & EverythingFound>({ key: "", overview: null, code: null, error: null });
  const key = JSON.stringify([repoPath, mode, query.trim()]);
  const remote = mode !== "refs" && query.trim() !== "";
  const current = remote && mode !== "everything" && found?.key === key ? found : null;
  const answered = mode === "everything" && everything.key === key ? everything : null;
  // What git found among the commits listed, while only some are (`within`).
  const all = useMemo(() => {
    if (!answered || !within) return answered;
    const overview = answered.overview;
    return {
      ...answered,
      overview: overview && { ...overview, messages: resultWithin(overview.messages, within), fileCommits: resultWithin(overview.fileCommits, within), hashes: resultWithin(overview.hashes, within) },
      code: answered.code && resultWithin(answered.code, within),
    };
  }, [answered, within]);
  /** Jump to the first match when git's answer comes. */
  const jump = useRef(false);

  useEffect(() => {
    if (!remote || !repoPath) return;
    const kind = mode;
    let live = true;
    const timer = window.setTimeout(() => {
      if (kind === "everything") {
        const empty = { overview: null, code: null, error: null };
        const fail = (e: unknown) => live && setEverything((was) => ({ ...(was.key === key ? was : empty), key, error: String(e) }));
        // The overview first; code takes longer, and fills in when it comes.
        searchOverview(repoPath, query)
          .then((overview) => live && setEverything((was) => ({ ...(was.key === key ? was : empty), key, overview })))
          .catch(fail);
        searchCommits(repoPath, "code", query)
          .then((code) => live && setEverything((was) => ({ ...(was.key === key ? was : empty), key, code })))
          .catch(fail);
        return;
      }
      searchCommits(repoPath, kind, query)
        .then((result) => live && setFound({ key, ids: new Set(result.ids), truncated: result.truncated, listed: result.listed ?? null, error: null }))
        .catch((e) => live && setFound({ key, ids: new Set(), truncated: false, listed: null, error: String(e) }));
    }, DEBOUNCE);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // `key` covers the query and mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, remote]);

  /** Every commit found for everything at once, by id. */
  const allIds = useMemo(() => {
    if (!all) return null;
    const overview = all.overview;
    return new Set([...(overview?.messages.ids ?? []), ...(overview?.fileCommits.ids ?? []), ...(overview?.hashes.ids ?? []), ...(all.code?.ids ?? [])]);
  }, [all]);

  const [onlyMatches, storeOnlyMatches] = useStoredState("search.onlyMatches", false);
  /** The switch was just turned on: its matches load straight away, not once typing pauses. */
  const switched = useRef(false);
  const setOnlyMatches = (on: boolean) => {
    switched.current = on;
    storeOnlyMatches(on);
  };
  /** The list has only a search's matches in it. */
  const showingOnly = loadedOnly.length > 0;
  // What's matched as you type (summaries, authors, branches and tags) is looked for in the
  // commits loaded with the whole history: while only matches are listed, the ones before.
  const [wholeHistory, setWholeHistory] = useState(commits);
  if (!showingOnly && commits !== wholeHistory) setWholeHistory(commits);
  const typedIn = showingOnly ? wholeHistory : commits;

  /** Every commit that matches, loaded or not; null while git is still looking for one kind. */
  const matching = useMemo(() => {
    const all = matchingIds(mode, query, typedIn, current?.ids ?? null, allIds);
    return all && within ? new Set([...all].filter((id) => within.has(id))) : all;
  }, [typedIn, query, mode, current, allIds, within]);
  /** A list of ids searched for together (in messages, or everything), and those no match mentions. */
  const list = mode === "messages" || mode === "everything" ? idList(query) : null;
  const listed = mode === "everything" ? (all?.overview?.messages.listed ?? null) : (current?.listed ?? null);
  const unmatched = useMemo(() => (list && listed && matching ? notMentioned(listed, matching) : []), [list, listed, matching]);
  const matches = useMemo(
    () => (commits && matching ? commits.flatMap((commit, index) => (matching.has(commit.id) ? [index] : [])) : []),
    [commits, matching],
  );
  // Nothing is dimmed while git is still looking for one kind.
  const matchIds = useMemo(() => (matching && commits ? new Set(matches.map((index) => commits[index].id)) : null), [matches, matching, commits]);

  // The matches to load on their own: they follow the search once typing pauses, and stay
  // while git looks for the next ones, so the list doesn't flash back to everything.
  const [onlyIds, setOnlyIds] = useState<string[]>([]);
  const wanted = onlyMatches && query.trim() !== "";
  const known = matching !== null;
  const matchingKey = idsToLoad(matching).join("\n");
  useEffect(() => {
    if (!wanted) return setOnlyIds((was) => (was.length ? [] : was));
    if (!known) return;
    const wait = switched.current ? 0 : DEBOUNCE;
    switched.current = false;
    const timer = window.setTimeout(() => setOnlyIds(matchingKey ? matchingKey.split("\n") : []), wait);
    return () => window.clearTimeout(timer);
  }, [wanted, known, matchingKey]);

  useEffect(() => {
    if (!current || !jump.current || !commits) return;
    jump.current = false;
    // While only matches are listed, the new ones may not be loaded yet: the newest, which
    // stays selected once they are.
    const first = matches[0] !== undefined ? commits[matches[0]].id : showingOnly ? current.ids.values().next().value : undefined;
    if (first) select(first);
  }, [current, matches, commits, select, showingOnly]);

  /**
   * Search for `text`, jumping to the first match as you type (or when git answers). A
   * prefix like `author:` or `tag:` searches that kind.
   */
  const search = (text: string) => {
    const prefix = searchPrefix(text);
    let next = mode;
    if (prefix) {
      next = prefix.mode;
      setMode(next);
      text = prefix.rest;
    }
    setQuery(text);
    if (next !== "refs" && next !== "everything") {
      jump.current = true;
      return;
    }
    // Among the whole history's commits, while only the last search's matches are listed.
    const first = typedIn ? (next === "refs" ? findRefMatches(typedIn, text) : findMatches(typedIn, text))[0] : undefined;
    if (typedIn && first !== undefined) select(typedIn[first].id);
  };

  const changeMode = (next: SearchMode) => {
    setMode(next);
    jump.current = next !== "refs" && next !== "everything";
    input.current?.focus();
  };

  const step = (direction: 1 | -1) => {
    const next = stepThrough(matches, selectedIndex ?? -1, direction);
    if (commits && next !== undefined) select(commits[next].id);
  };

  const focus = () => {
    input.current?.focus();
    input.current?.select();
  };

  /** Commits git found for the search that aren't among the loaded ones. */
  const loaded = useMemo(() => new Set(commits?.map((commit) => commit.id)), [commits]);
  const foundIds = mode === "everything" ? allIds : (current?.ids ?? null);
  const notLoaded = foundIds ? [...foundIds].filter((id) => !loaded.has(id) && (!within || within.has(id))).length : 0;

  return {
    query,
    mode,
    input,
    matches,
    matchIds,
    /**
     * How many commits match, loaded or not; null while git is still looking (or there's no
     * search), and for a list of ids until git has said which commits mention each.
     */
    found: list && !listed ? null : (matching?.size ?? null),
    /** The ids searched for together, when the search is a list of them (`idList`). */
    list,
    /** Those of `list` that none of the matches mention (once git has answered). */
    unmatched,
    /** "Only these commits": hide the commits that don't match, instead of dimming them. */
    onlyMatches,
    setOnlyMatches,
    /** The commits to load on their own, while only matches are shown (none otherwise). */
    onlyIds,
    showingOnly,
    search,
    setMode: changeMode,
    /** Search `text` in one kind: Show all, an author or a file from Everything's results. */
    searchKind: (kind: SearchMode, text: string) => {
      changeMode(kind);
      setQuery(text);
    },
    step,
    focus,
    clear: () => setQuery(""),
    /** What Everything found, by kind (null when it isn't searching everything). */
    everything: mode === "everything" && query.trim() ? { query: query.trim(), found: all, searching: !all?.overview || !all.code } : null,
    /** "3 of 12", for the search field, and how a search of git is going. */
    position: {
      query,
      mode,
      total: matches.length,
      current: selectedIndex !== undefined ? matches.indexOf(selectedIndex) + 1 : 0,
      /** git hasn't answered yet (for everything, the loaded commits that match count meanwhile). */
      searching: remote && (mode === "everything" ? !all?.overview && matches.length === 0 : !current),
      /** Commits git found that aren't among the loaded ones. */
      notLoaded,
      truncated: current?.truncated ?? false,
      error: current?.error ?? all?.error ?? null,
    },
  };
}
export type Search = ReturnType<typeof useSearch>;
