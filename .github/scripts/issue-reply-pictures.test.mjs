import { describe, expect, it } from "vitest";
import { decide, isCommit, KEEP_DAYS, pictureLinks } from "./issue-reply-pictures.mjs";

const repository = "shikoko/tributary";
const sha = "a16882d8b946d361d86a4328a21c1d706687516c";
const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-12-21T05:41:00Z");
const closed = (days) => ({ state: "closed", closed_at: new Date(now - days * DAY).toISOString() });
const reply = (ref, path = "441/1-push-in-the-toolbar.png") => `**Push** is in the toolbar:\n\n![Push in the toolbar](https://github.com/${repository}/raw/${ref}/${path})`;

describe("links to an issue's pictures", () => {
  it("are found on the branch and in the older folder on develop, with what they name", () => {
    const text = [
      reply(sha),
      reply("issue-replies"),
      `![old](https://github.com/${repository}/raw/${sha}/docs/issue-replies/441/2-narrow.png)`,
      `[raw](https://raw.githubusercontent.com/${repository}/issue-replies/441/3.png)`,
    ].join("\n");
    expect(pictureLinks(text, 441, repository).map(({ ref }) => ref)).toEqual([sha, "issue-replies", sha, "issue-replies"]);
  });

  it("leave out other issues' folders, other repositories and release notes' clips", () => {
    const text = [
      reply(sha, "4410/1.png"),
      reply(sha, "44/1.png"),
      `![x](https://github.com/someone/tributary/raw/${sha}/441/1.png)`,
      `![clip](https://github.com/${repository}/raw/${sha}/docs/release-notes/v0.25.0/push.webp)`,
    ].join("\n");
    expect(pictureLinks(text, 441, repository)).toEqual([]);
  });

  it("keep working once the files are gone when they name a commit", () => {
    expect(isCommit(sha)).toBe(true);
    expect(isCommit("issue-replies")).toBe(false);
    expect(isCommit("develop")).toBe(false);
    expect(isCommit(sha.slice(0, 7))).toBe(false);
  });
});

describe("an issue's folder", () => {
  it(`is removed once the issue has been closed for ${KEEP_DAYS} days, its links naming commits`, () => {
    const result = decide({ number: 441, issue: closed(KEEP_DAYS), texts: ["", reply(sha)], repository, now });
    expect(result).toEqual({ remove: true, why: `#441 closed ${KEEP_DAYS} days ago: its pictures are removed (links to them name a commit, and keep working).` });
  });

  it("is kept while the issue is open", () => {
    expect(decide({ number: 441, issue: { state: "open", closed_at: null }, texts: [reply(sha)], repository, now })).toEqual({ remove: false, why: "#441 is open." });
  });

  it(`is kept for ${KEEP_DAYS} days after the issue closes`, () => {
    expect(decide({ number: 441, issue: closed(1), texts: [reply(sha)], repository, now })).toEqual({ remove: false, why: `#441 closed 1 day ago: kept until it's ${KEEP_DAYS}.` });
  });

  it("is kept, with a warning, when a link names the branch", () => {
    const result = decide({ number: 441, issue: closed(30), texts: [reply(sha), reply("issue-replies")], repository, now });
    expect(result).toEqual({ remove: false, warn: true, why: "#441 links to its pictures by issue-replies, not by a commit: kept, as removing them would break that link." });
  });

  it("is left alone when there's no issue by its number", () => {
    expect(decide({ number: 9999, issue: null, texts: [], repository, now }).remove).toBe(false);
  });
});
