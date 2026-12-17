import { describe, expect, it } from "vitest";
import type { CommitRow } from "../api";
import { findMatches, findRefMatches, idList, idsToLoad, matchingIds, mentionsId, notMentioned, oneLine, pasteOnOneLine, resultWithin, searchPrefix } from "./search";

const commit = (id: string, refs: [string, string][], summary = ""): CommitRow =>
  ({ kind: "commit", id, summary, authorName: "Maya Chen", authorEmail: "maya@example.com", refs: refs.map(([name, kind]) => ({ name, kind, current: false })) }) as unknown as CommitRow;

describe("searchPrefix", () => {
  it("reads the kind to search from a prefix, and keeps the rest", () => {
    expect(searchPrefix("author:maya")).toEqual({ mode: "authors", rest: "maya" });
    expect(searchPrefix("Tag: v0.2")).toEqual({ mode: "refs", rest: "v0.2" });
    expect(searchPrefix("branch:feature/")).toEqual({ mode: "refs", rest: "feature/" });
    expect(searchPrefix("hash:35e1")).toEqual({ mode: "hashes", rest: "35e1" });
    expect(searchPrefix("file:*.psd")).toEqual({ mode: "files", rest: "*.psd" });
    expect(searchPrefix("code: PAGE_SIZE")).toEqual({ mode: "code", rest: "PAGE_SIZE" });
    expect(searchPrefix("message:fix")).toEqual({ mode: "messages", rest: "fix" });
  });

  it("leaves words that aren't a prefix alone", () => {
    expect(searchPrefix("fix: the counter")).toBeNull();
    expect(searchPrefix("export")).toBeNull();
  });
});

describe("findRefMatches", () => {
  it("finds the commits with a branch or tag by name, ignoring case, but not stashes", () => {
    const commits = [commit("a", [["feature/Export", "branch"]]), commit("b", [["v0.2.0", "tag"]]), commit("c", [["stash@{0}", "stash"]]), commit("d", [["origin/feature/export", "remote"]])];
    expect(findRefMatches(commits, "export")).toEqual([0, 3]);
    expect(findRefMatches(commits, "V0.2")).toEqual([1]);
    expect(findRefMatches(commits, "stash")).toEqual([]);
  });
});

describe("matchingIds", () => {
  const loaded = [
    commit("c3", [["feature/sync", "branch"]], "Document the sync protocol"),
    commit("c2", [], "Store notes in IndexedDB"),
    commit("c1", [["v0.1.0", "tag"]], "Add a sync client skeleton"),
  ];

  it("has nothing to show without a search", () => {
    expect(matchingIds("everything", "  ", loaded, null, null)).toBeNull();
    expect(matchingIds("refs", "", loaded, null, null)).toBeNull();
    expect(matchingIds("messages", "sync", undefined, new Set(["c1"]), null)).toBeNull();
  });

  it("matches branches and tags in the loaded commits as you type", () => {
    expect(matchingIds("refs", "SYNC", loaded, null, null)).toEqual(new Set(["c3"]));
  });

  it("waits for git for one kind, then has all it found, loaded or not", () => {
    expect(matchingIds("messages", "sync", loaded, null, null)).toBeNull();
    expect(matchingIds("messages", "sync", loaded, new Set(["c3", "c1", "old"]), null)).toEqual(new Set(["c3", "c1", "old"]));
  });

  it("matches everything as you type, and adds what git finds once it answers", () => {
    expect(matchingIds("everything", "sync", loaded, null, null)).toEqual(new Set(["c3", "c1"]));
    expect(matchingIds("everything", "sync", loaded, null, new Set(["c2", "old"]))).toEqual(new Set(["c3", "c1", "c2", "old"]));
  });
});

describe("idsToLoad", () => {
  it("lists the matches in the same order however they were found", () => {
    expect(idsToLoad(new Set(["c3", "c1", "c2"]))).toEqual(["c1", "c2", "c3"]);
    expect(idsToLoad(new Set(["c2", "c3", "c1"]))).toEqual(idsToLoad(new Set(["c1", "c2", "c3"])));
  });

  it("is empty without matches", () => {
    expect(idsToLoad(null)).toEqual([]);
    expect(idsToLoad(new Set())).toEqual([]);
  });
});

describe("idList", () => {
  it("reads two or more ticket ids, separated by spaces, commas, semicolons or lines", () => {
    expect(idList("BILL-142 BILL-150")).toEqual(["BILL-142", "BILL-150"]);
    expect(idList("BILL-142, BILL-150;OPS-7")).toEqual(["BILL-142", "BILL-150", "OPS-7"]);
    expect(idList("  #12\n#15\t")).toEqual(["#12", "#15"]);
    expect(idList("proj_web-3 PROJ2-14")).toEqual(["proj_web-3", "PROJ2-14"]);
  });

  it("keeps each id once, ignoring case, as first written", () => {
    expect(idList("BILL-142 bill-142 BILL-150")).toEqual(["BILL-142", "BILL-150"]);
    expect(idList("BILL-142 bill-142")).toBeNull();
  });

  it("leaves one id, words and other searches alone", () => {
    expect(idList("BILL-142")).toBeNull();
    expect(idList("fix BILL-142")).toBeNull();
    expect(idList("BILL-142 and BILL-150")).toBeNull();
    expect(idList("v1.2 v1.3")).toBeNull();
    expect(idList("12-14 15-16")).toBeNull();
    expect(idList("")).toBeNull();
    expect(idList(" , ")).toBeNull();
  });
});

describe("mentionsId", () => {
  it("finds an id as a whole, ignoring case", () => {
    expect(mentionsId("BILL-142: round the totals", "BILL-142")).toBe(true);
    expect(mentionsId("Round the totals (bill-142)", "BILL-142")).toBe(true);
    expect(mentionsId("Fixes #12.", "#12")).toBe(true);
    expect(mentionsId("[BILL-142]", "BILL-142")).toBe(true);
    expect(mentionsId("BILL-142a", "BILL-142")).toBe(true);
  });

  it("doesn't find it inside a longer id", () => {
    expect(mentionsId("BILL-1423: other work", "BILL-142")).toBe(false);
    expect(mentionsId("XBILL-142", "BILL-142")).toBe(false);
    expect(mentionsId("SUB-BILL-142", "BILL-142")).toBe(false);
    expect(mentionsId("MY_BILL-142", "BILL-142")).toBe(false);
    expect(mentionsId("#123", "#12")).toBe(false);
  });

  it("finds a later mention after one inside a longer id", () => {
    expect(mentionsId("BILL-1423 and BILL-142", "BILL-142")).toBe(true);
  });
});

describe("pasting into the search box", () => {
  it("puts ids pasted from a column on one line", () => {
    expect(oneLine("BILL-142\r\nBILL-150\n\n  BILL-163\n")).toBe("BILL-142 BILL-150 BILL-163");
  });

  it("pastes lines over the selected text, and leaves one-line text to the box", () => {
    expect(pasteOnOneLine("ab", 1, 1, "BILL-1\nBILL-2")).toBe("aBILL-1 BILL-2b");
    expect(pasteOnOneLine("old text", 0, 8, "BILL-1\nBILL-2\n")).toBe("BILL-1 BILL-2");
    expect(pasteOnOneLine("ab", 1, 1, "BILL-1 BILL-2")).toBeNull();
  });
});

describe("searching for a list of ids", () => {
  const commits = [
    commit("c4", [], "BILL-1423: Export invoices as CSV"),
    commit("c3", [], "Round the totals (BILL-142)"),
    commit("c2", [], "BILL-150 Show the due date"),
    commit("c1", [["main", "branch"]], "Add the billing page"),
  ];

  it("matches the loaded commits that mention any of the ids as a whole", () => {
    expect(findMatches(commits, "BILL-142 BILL-150")).toEqual([1, 2]);
    expect(findMatches(commits, "bill-150, BILL-999")).toEqual([2]);
  });

  it("searches one id as text, as before", () => {
    expect(findMatches(commits, "BILL-142")).toEqual([0, 1]);
  });

  it("names the ids none of the matches mention, in the order given", () => {
    const listed = [
      { id: "BILL-150", commits: ["c2"] },
      { id: "BILL-999", commits: [] },
      { id: "BILL-142", commits: ["c3", "old"] },
      { id: "OPS-7", commits: ["elsewhere"] },
    ];
    expect(notMentioned(listed, new Set(["c2", "c3"]))).toEqual(["BILL-999", "OPS-7"]);
    expect(notMentioned(listed, new Set(["old"]))).toEqual(["BILL-150", "BILL-999", "OPS-7"]);
  });
});

describe("searching text, as before lists of ids", () => {
  const person = (id: string, summary: string, authorName: string, authorEmail: string, refs: [string, string][] = []) =>
    ({ ...commit(id, refs, summary), authorName, authorEmail }) as CommitRow;
  const commits = [
    { kind: "worktree", id: "worktree", summary: "fix the sidebar", authorName: "", authorEmail: "", refs: [] } as unknown as CommitRow,
    person("35e1a2b9c0", "Fix the note counter in the sidebar", "Lena Fischer", "lena@example.com", [["feature/sidebar", "branch"]]),
    person("8bea0557cf", "Speed up opening large notebooks", "Priya Nair", "priya@example.com", [["v0.3.0", "tag"]]),
    person("db43f953b6", "BILL-142 Round invoice totals", "Sam Okafor", "sam@example.com"),
    person("3a6d9bb293", "BILL-1423 Log slow queries", "Maya Chen", "maya@example.com"),
  ];

  it("matches a word or phrase in the message, ignoring case, but not the uncommitted changes", () => {
    expect(findMatches(commits, "SIDEBAR")).toEqual([1]);
    expect(findMatches(commits, "opening large")).toEqual([2]);
    expect(findMatches(commits, "  note counter ")).toEqual([1]);
  });

  it("matches authors' names and emails, branches and tags, and the start of a commit's id", () => {
    expect(findMatches(commits, "priya")).toEqual([2]);
    expect(findMatches(commits, "sam@example")).toEqual([3]);
    expect(findMatches(commits, "feature/side")).toEqual([1]);
    expect(findMatches(commits, "v0.3")).toEqual([2]);
    expect(findMatches(commits, "35e1")).toEqual([1]);
    expect(findMatches(commits, "3a6d9bb293")).toEqual([4]);
  });

  it("looks for ids among other words as text: one id finds longer ones", () => {
    expect(findMatches(commits, "BILL-142")).toEqual([3, 4]);
    expect(findMatches(commits, "BILL-142 Round")).toEqual([3]);
    expect(idList("BILL-142 Round")).toBeNull();
    expect(idList("fix the note counter")).toBeNull();
    expect(idList("35e1a2b9c0")).toBeNull();
    expect(idList("v0.3.0 v0.2.0")).toBeNull();
    expect(idList("feature/sidebar")).toBeNull();
    expect(idList("maya@example.com priya@example.com")).toBeNull();
  });

  it("keeps a pasted id or hash on its own, and leaves one-line pastes to the box", () => {
    expect(pasteOnOneLine("", 0, 0, "35e1a2b9c0\n")).toBe("35e1a2b9c0");
    expect(pasteOnOneLine("", 0, 0, "Fix the note counter")).toBeNull();
    expect(pasteOnOneLine("fix ", 4, 4, "the note\ncounter")).toBe("fix the note counter");
  });

  it("keeps what git found as it is while the whole history is listed", () => {
    const found = { ids: ["a", "b"], commits: [{ id: "a" }, { id: "b" }], truncated: true } as never;
    expect(resultWithin(found, null)).toBe(found);
    expect(resultWithin(found, new Set(["b"]))).toEqual({ ids: ["b"], commits: [{ id: "b" }], truncated: true });
  });
});
