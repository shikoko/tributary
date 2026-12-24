import { describe, expect, it } from "vitest";
import { check, checkRepository, counted, lineCount, LIMIT } from "./file-lengths.mjs";

describe("which files count", () => {
  it("counts code, styles, scripts and workflows", () => {
    for (const path of ["src/App.tsx", "src/lib/graph.ts", "src-tauri/src/lib.rs", "src/styles/diff.css", "tools/preview/shim.js", "tools/preview/demo.mjs", ".github/workflows/checks.yml", ".github/scripts/check-workflows.py", "src-tauri/Cargo.toml", "site/index.html"]) {
      expect(counted(path), path).toBe(true);
    }
  });

  it("leaves out what a tool writes, lock files, translations, data and words", () => {
    for (const path of ["src/api/generated.ts", "src-tauri/setup/gen/schemas/capabilities.json", "src-tauri/gen/schemas/acl-manifests.json", "src-tauri/Cargo.lock", "package-lock.json", "src/i18n/locales/fr.json", "src-tauri/tests/bitbucket/pipeline-steps.json", "docs/development.md", "THIRD_PARTY_NOTICES.txt", "docs/release-notes/v0.26.0/fedora.webp"]) {
      expect(counted(path), path).toBe(false);
    }
  });
});

describe("a file's length", () => {
  it("is its lines, as an editor numbers them", () => {
    expect(lineCount("")).toBe(0);
    expect(lineCount("one")).toBe(1);
    expect(lineCount("one\n")).toBe(1);
    expect(lineCount("one\ntwo\n")).toBe(2);
    expect(lineCount("one\n\nthree")).toBe(3);
  });
});

describe("the limit", () => {
  it(`passes files of up to ${LIMIT} lines`, () => {
    expect(check({ "src/a.ts": LIMIT, "src/b.ts": 12 }, {})).toEqual({ problems: [], updated: {} });
  });

  it("fails a new file over it", () => {
    const { problems } = check({ "src/a.ts": LIMIT + 1 }, {});
    expect(problems).toEqual([`src/a.ts has ${LIMIT + 1} lines, more than ${LIMIT}: split it into smaller files.`]);
  });

  it("lets a listed file stay as long as it was", () => {
    expect(check({ "src/long.tsx": 2131 }, { "src/long.tsx": 2131 })).toEqual({ problems: [], updated: { "src/long.tsx": 2131 } });
  });

  it("fails a listed file that got longer, and --update keeps its number", () => {
    const { problems, updated } = check({ "src/long.tsx": 2140 }, { "src/long.tsx": 2131 });
    expect(problems).toEqual(["src/long.tsx has 2140 lines, more than the 2131 it had: make it shorter, not longer (split it)."]);
    expect(updated).toEqual({ "src/long.tsx": 2131 });
  });

  it("asks for a lower number once a listed file is shorter", () => {
    const { problems, updated } = check({ "src/long.tsx": 1500 }, { "src/long.tsx": 2131 });
    expect(problems).toEqual(["src/long.tsx has 1500 lines now, fewer than the 2131 in long-files.json: lower its number (--update does)."]);
    expect(updated).toEqual({ "src/long.tsx": 1500 });
  });

  it("takes a listed file off once it's within the limit, or gone", () => {
    const { problems, updated } = check({ "src/long.tsx": 280 }, { "src/long.tsx": 2131, "src/gone.ts": 700 });
    expect(problems).toEqual([
      `src/long.tsx has 280 lines now, within ${LIMIT}: take it off long-files.json (--update does).`,
      "src/gone.ts is in long-files.json, but isn't in the repository: take it off (--update does).",
    ]);
    expect(updated).toEqual({});
  });

  it("holds for the repository as it is", () => {
    expect(checkRepository().problems).toEqual([]);
  });
});
