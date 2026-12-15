import { describe, expect, it } from "vitest";
import type { CommitRow } from "../api";
import { findRefMatches, idsToLoad, matchingIds, searchPrefix } from "./search";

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
