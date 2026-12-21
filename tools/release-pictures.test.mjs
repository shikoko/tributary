import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BUILT_IN, builtIn, compareVersions, moduleCode, readNotes } from "./release-pictures.mjs";

describe("the release notes' pictures built into the app", () => {
  const files = ["v0.9.0/lanes.webp", "v0.10.0/search.webp", "v0.10.0/tabs.webp", "v0.11.0/fork.webp", "v0.12.0/rpm.webp"];

  it("are the newest releases' only, by their numbers", () => {
    expect(compareVersions("0.10.0", "0.9.0")).toBe(1);
    expect(builtIn(["0.9.0", "0.10.0", "0.11.0", "0.12.0"], files, 2)).toEqual(["v0.11.0/fork.webp", "v0.12.0/rpm.webp"]);
    expect(builtIn(["0.9.0", "0.10.0", "0.11.0", "0.12.0"], files, 3)).toEqual(["v0.10.0/search.webp", "v0.10.0/tabs.webp", "v0.11.0/fork.webp", "v0.12.0/rpm.webp"]);
  });

  it("counts a version with notes but no pictures among the newest", () => {
    expect(builtIn(["0.11.0", "0.12.0", "0.13.0"], files, 2)).toEqual(["v0.12.0/rpm.webp"]);
  });

  it("makes a module of their addresses, and the list of every picture", () => {
    const code = moduleCode("C:\\Users\\maya\\tributary\\docs\\release-notes", ["v0.12.0/rpm.webp"], files);
    expect(code).toContain('import p0 from "C:/Users/maya/tributary/docs/release-notes/v0.12.0/rpm.webp?url";');
    expect(code).toContain('  "v0.12.0/rpm.webp": p0,');
    expect(code).toContain(`export const pictures = ${JSON.stringify(files)};`);
  });

  it("reads the repository's own notes: the last three releases' pictures go in", () => {
    const { notes, files: all } = readNotes(fileURLToPath(new URL("../docs/release-notes", import.meta.url)));
    expect(notes.length).toBeGreaterThan(BUILT_IN);
    const kept = builtIn(notes, all);
    const versions = new Set(kept.map((file) => file.split("/")[0]));
    expect(versions.size).toBeLessThanOrEqual(BUILT_IN);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(all.length);
  });
});
