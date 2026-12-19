import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitRow, FileChange } from "../api";
import { ALL_KEY, FOLDED_FROM } from "../lib/commitChanges";
import { CommitChanges } from "./CommitChanges";

/** Local storage as the app keeps it, with what was remembered before this start. */
function remember(entries: Record<string, string>) {
  const store = new Map(Object.entries(entries));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
}

const STORED = `tributary.${ALL_KEY}`;

function commit(id: string): CommitRow {
  return {
    id,
    kind: "commit",
    summary: "Add a theme picker",
    authorName: "Maya Chen",
    authorEmail: "maya@example.com",
    time: 1_765_000_000,
    commitTime: 1_765_000_000,
    parents: ["1".repeat(40)],
    refs: [],
    graph: { lane: 0, color: 0, lines: [] },
  } as unknown as CommitRow;
}

function files(count: number): FileChange[] {
  return Array.from({ length: count }, (_, index) => ({ path: `src/themes/theme${index}.ts`, oldPath: null, status: "modified" }) as FileChange);
}

/** The Changes tab for a commit of `count` files, as it first shows. */
function changes(count: number, id = "a".repeat(40)): { html: string; open: number; folded: number; button: string | undefined } {
  const html = renderToStaticMarkup(<CommitChanges repoPath="/demo/notebook" commit={commit(id)} files={files(count)} total={count} />);
  return {
    html,
    open: html.split('aria-expanded="true"').length - 1,
    folded: html.split('aria-expanded="false"').length - 1,
    button: /<span class="button-label">([^<]*)<\/span>/.exec(html)?.[1],
  };
}

beforeEach(() => remember({}));
afterEach(() => vi.unstubAllGlobals());

describe("the Changes tab's files, as a commit first shows them", () => {
  it("opens every file of a commit with a few, with nothing remembered", () => {
    const shown = changes(3);
    expect(shown.open).toBe(3);
    expect(shown.folded).toBe(0);
    expect(shown.button).toBe("Collapse all");
  });

  it("folds every file of a commit with many, with nothing remembered", () => {
    const shown = changes(FOLDED_FROM + 1);
    expect(shown.open).toBe(0);
    expect(shown.folded).toBe(FOLDED_FROM + 1);
    expect(shown.button).toBe("Expand all");
  });

  it("folds every file to its name after Collapse all, for any commit and after a restart", () => {
    remember({ [STORED]: "false" });
    for (const id of ["a".repeat(40), "b".repeat(40)]) {
      const shown = changes(3, id);
      expect(shown.open).toBe(0);
      expect(shown.folded).toBe(3);
      expect(shown.button).toBe("Expand all");
      // Nothing of a folded file's changes is shown, or read.
      expect(shown.html).not.toContain("changes-body");
    }
  });

  it("opens every file after Expand all, even in a commit with many", () => {
    remember({ [STORED]: "true" });
    const shown = changes(FOLDED_FROM + 10);
    expect(shown.open).toBe(FOLDED_FROM + 10);
    expect(shown.folded).toBe(0);
    expect(shown.button).toBe("Collapse all");
  });

  it("goes by how many files there are when what's remembered isn't Expand all or Collapse all", () => {
    for (const value of ['"folded"', "1", "null", "{}", "not json"]) {
      remember({ [STORED]: value });
      expect(changes(3).open, value).toBe(3);
      expect(changes(FOLDED_FROM + 1).open, value).toBe(0);
    }
  });

  it("has no Expand all or Collapse all for a commit without files", () => {
    remember({ [STORED]: "false" });
    const shown = changes(0);
    expect(shown.button).toBeUndefined();
    expect(shown.html).toContain("changes-message");
  });
});
