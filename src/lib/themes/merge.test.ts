import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, normalizeAppearance } from "../appearance";
import { addTheme, importAppearance, mergeThemes } from "./merge";
import { MAX_OWN_THEMES } from "./own";
import type { OwnTheme } from "./types";

const teal: OwnTheme = { id: "own-1", name: "My Mocha", start: "catppuccin-mocha", main: { accent: "#94e2d5" }, set: { "--lane-main": "#fab387", "--bg-panel": "#111111" }, aside: [] };
const pink: OwnTheme = { ...teal, main: { accent: "#f5c2e7" } };
const paper: OwnTheme = { id: "own-2", name: "Paper", start: "tributary-light", main: { background: "#faf4e8" }, set: {}, aside: [] };
const listed = (themes: OwnTheme[]) => themes.map((theme) => [theme.id, theme.name, theme.main.accent ?? null]);

describe("bringing in themes from another computer", () => {
  it("adds them after the ones here", () => {
    const { themes, ids } = mergeThemes([teal], [{ ...paper, id: "own-1" }]);
    expect(themes).toEqual([teal, paper]);
    expect([...ids]).toEqual([["own-1", "own-2"]]);
  });

  it("keeps both copies of a theme changed on both computers", () => {
    const { themes, ids } = mergeThemes([teal], [pink]);
    expect(listed(themes)).toEqual([["own-1", "My Mocha", "#94e2d5"], ["own-2", "My Mocha 2", "#f5c2e7"]]);
    expect(ids.get("own-1")).toBe("own-2");
  });

  it("doesn't add a theme that's here already, whatever it's called there", () => {
    // The same colours, in another order.
    const same = { ...teal, id: "own-7", name: "Teal", set: { "--bg-panel": "#111111", "--lane-main": "#fab387" } };
    const { themes, ids } = mergeThemes([paper, teal], [same]);
    expect(themes).toEqual([paper, teal]);
    expect(ids.get("own-7")).toBe("own-1");
    // Importing the same file again changes nothing.
    const once = mergeThemes([teal], [pink, paper]).themes;
    expect(mergeThemes(once, [pink, paper]).themes).toEqual(once);
  });

  it("brings in two themes with the same colours as two, and matches each to one here", () => {
    const copy = { ...teal, id: "own-2", name: "My Mocha 2" };
    expect(mergeThemes([], [teal, copy]).themes).toEqual([teal, copy]);
    const { themes, ids } = mergeThemes([teal, copy], [copy, teal]);
    expect(themes).toEqual([teal, copy]);
    expect([ids.get("own-1"), ids.get("own-2")]).toEqual(["own-1", "own-2"]);
    expect(mergeThemes([teal], [teal, copy]).themes).toEqual([teal, copy]);
  });

  it("takes which colours are set aside from there, with the choices in Settings", () => {
    const [theme] = mergeThemes([teal], [{ ...teal, name: "Other", aside: ["--lane-main"] }]).themes;
    expect(theme).toEqual({ ...teal, aside: ["--lane-main"] });
  });

  it("leaves the lists it's given as they were, and a theme with no name without one", () => {
    const here = [teal];
    const { themes } = mergeThemes(here, [{ ...pink, name: "" }, { ...paper, name: "" }]);
    expect(here).toEqual([teal]);
    expect(themes.map((theme) => theme.name)).toEqual(["My Mocha", "", ""]);
  });

  it("adds to a list that's full", () => {
    const full = Array.from({ length: MAX_OWN_THEMES }, (_, index) => ({ ...paper, id: `own-${index + 1}`, name: `Paper ${index}` }));
    expect(mergeThemes(full, [teal]).themes.length).toBe(MAX_OWN_THEMES + 1);
  });
});

describe("importing the appearance settings", () => {
  const there = normalizeAppearance({ theme: "system", darkTheme: "own-1", lightTheme: "own-2", ownThemes: [pink, paper], nodes: "dots" });

  it("uses the themes chosen there, by the ids they have here", () => {
    const here = normalizeAppearance({ darkTheme: "own-1", ownThemes: [teal] });
    const next = importAppearance(here, there);
    expect(listed(next.ownThemes!)).toEqual([["own-1", "My Mocha", "#94e2d5"], ["own-2", "My Mocha 2", "#f5c2e7"], ["own-3", "Paper", null]]);
    expect([next.theme, next.darkTheme, next.lightTheme, next.nodes]).toEqual(["system", "own-2", "own-3", "dots"]);
    // They hold together: nothing is lost when they're read back.
    expect(normalizeAppearance(next)).toEqual(next);
  });

  it("keeps the themes here when there are none there, as from an older version", () => {
    const next = importAppearance({ darkTheme: "own-1", ownThemes: [teal] }, { theme: "light", accent: "#ff4f9a" });
    expect(next).toEqual({ theme: "light", accent: "#ff4f9a", ownThemes: [teal] });
    expect(importAppearance({ ownThemes: [teal] }, { ...DEFAULT_APPEARANCE, darkTheme: "catppuccin-mocha" }).darkTheme).toBe("catppuccin-mocha");
  });

  it("copes with nothing here, and with settings that aren't", () => {
    for (const here of [null, undefined, 3, "x", {}, { ownThemes: 5 }]) expect(importAppearance(here, there)).toEqual(there);
    for (const imported of [null, 3, "x", []]) expect(importAppearance({ ownThemes: [teal] }, imported).ownThemes).toEqual([teal]);
  });
});

describe("adding a theme someone shared", () => {
  const here = normalizeAppearance({ theme: "dark", darkTheme: "own-1", ownThemes: [teal] });
  const shared = { ...paper, id: "shared" };

  it("adds it with an id of its own, and uses it", () => {
    const { appearance, id } = addTheme(here, shared);
    expect(id).toBe("own-2");
    expect(appearance.ownThemes).toEqual([teal, paper]);
    expect([appearance.theme, appearance.lightTheme, appearance.darkTheme]).toEqual(["light", "own-2", "own-1"]);
    expect(here.ownThemes).toEqual([teal]);
  });

  it("uses the one that's here already, as it is", () => {
    const covered = { ...paper, name: "Mine", set: { "--lane-main": "#123456" }, aside: ["--lane-main"] };
    const { appearance, id } = addTheme({ ...here, ownThemes: [teal, covered] }, { ...shared, set: covered.set });
    expect(id).toBe("own-2");
    expect(appearance.ownThemes).toEqual([teal, covered]);
    expect(appearance.lightTheme).toBe("own-2");
  });

  it("keeps following the system", () => {
    const { appearance } = addTheme({ ...here, theme: "system" }, shared);
    expect([appearance.theme, appearance.lightTheme]).toEqual(["system", "own-2"]);
  });
});
