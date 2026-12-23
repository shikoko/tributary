import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, normalizeAppearance, type Appearance } from "../../lib/appearance";
import type { OwnTheme } from "../../lib/themes/types";
import { planLook } from "./appearance";

const teal: OwnTheme = { id: "own-1", name: "My Mocha", start: "catppuccin-mocha", main: { accent: "#94e2d5" }, set: { "--lane-main": "#fab387" }, aside: [] };
const pink: OwnTheme = { ...teal, main: { accent: "#f5c2e7" } };
const paper: OwnTheme = { id: "own-2", name: "Paper", start: "tributary-light", main: { background: "#faf4e8" }, set: {}, aside: [] };

const BOTH = { themes: true, appearance: true };
const plan = (here: unknown, there: unknown, on = BOTH, systemDark = true) => planLook(here, there, on, systemDark);
const themes = ({ ownThemes }: Appearance) => ownThemes.map(({ id, name }) => [id, name]);
const said = ({ changes }: ReturnType<typeof planLook>) => changes.map(({ label, from, to, stays }) => `${label}: ${stays ?? (to === undefined ? "" : `${from} → ${to}`)}`);

describe("the themes in a file", () => {
  const here = { theme: "dark", darkTheme: "own-1", ownThemes: [teal] };
  const there = normalizeAppearance({ theme: "system", darkTheme: "own-1", lightTheme: "own-2", ownThemes: [pink, paper], nodes: "dots" });

  it("are added to the ones here, and the ones in use there are in use here, by the ids they have here", () => {
    const { added, after } = plan(here, there);
    expect(added).toEqual([{ id: "own-2", name: "My Mocha 2" }, { id: "own-3", name: "Paper" }]);
    expect(themes(after)).toEqual([["own-1", "My Mocha"], ["own-2", "My Mocha 2"], ["own-3", "Paper"]]);
    expect([after.theme, after.darkTheme, after.lightTheme, after.nodes]).toEqual(["system", "own-2", "own-3", "dots"]);
    // They hold together: nothing is lost when they're read back.
    expect(normalizeAppearance(after)).toEqual(after);
  });

  it("add nothing the second time", () => {
    const once = plan(here, there).after;
    const again = plan(once, there);
    expect([again.added, again.changes, again.after]).toEqual([[], [], once]);
  });

  it("are added alone when the appearance isn't imported, and nothing here looks different", () => {
    const { after } = plan(here, there, { themes: true, appearance: false });
    expect(after).toEqual({ ...normalizeAppearance({ theme: "dark", darkTheme: "own-1" }), darkTheme: "own-1", ownThemes: [teal, { ...pink, id: "own-2", name: "My Mocha 2" }, { ...paper, id: "own-3" }] });
  });

  it("are left out when they aren't imported, and what would have used them stays as it is, and says so", () => {
    const left = plan(here, there, { themes: false, appearance: true });
    expect(themes(left.after)).toEqual([["own-1", "My Mocha"]]);
    expect([left.after.theme, left.after.darkTheme, left.after.lightTheme]).toEqual(["system", "own-1", DEFAULT_APPEARANCE.lightTheme]);
    expect(said(left)).toEqual([
      "Theme: My Mocha → Follow the system",
      "Commits on the graph: Their authors' pictures → Dots",
      "When your system is light: Paper isn't imported, so Tributary Light stays",
      "When your system is dark: My Mocha 2 isn't imported, so My Mocha stays",
    ]);
    // Still listed, to tick again, and drawn as they'd be.
    expect(left.added.length).toBe(2);
    expect(themes(left.whole).length).toBe(3);
  });

  it("change nothing with neither imported", () => {
    const { before, after } = plan(here, there, { themes: false, appearance: false });
    expect(after).toEqual(before);
  });

  it("that are here already are used, imported or not", () => {
    const { added, after } = plan({ ownThemes: [paper, teal] }, { theme: "dark", darkTheme: "own-7", ownThemes: [{ ...teal, id: "own-7", name: "Teal" }] }, { themes: false, appearance: true });
    expect([added, after.darkTheme]).toEqual([[], "own-1"]);
  });

  it("take which of their colours are set aside with the choices in Settings, not without them", () => {
    const aside = { ownThemes: [{ ...teal, aside: ["--lane-main"] }] };
    expect(plan({ ownThemes: [teal] }, aside).after.ownThemes[0].aside).toEqual(["--lane-main"]);
    expect(plan({ ownThemes: [teal] }, aside, { themes: true, appearance: false }).after.ownThemes[0].aside).toEqual([]);
    expect(plan({}, aside, { themes: true, appearance: false }).after.ownThemes[0].aside).toEqual([]);
  });

  it("without a name are called what the app calls them", () => {
    expect(plan({}, { ownThemes: [{ ...paper, name: "" }] }).added).toEqual([{ id: "own-1", name: "Your theme" }]);
  });
});

describe("what's chosen in a file's appearance", () => {
  it("takes the place of what's chosen here, but only what the file has", () => {
    // From a version that had no themes yet.
    const { after, changes } = plan({ darkTheme: "own-1", ownThemes: [teal], nodes: "dots", curves: "tight" }, { theme: "light", nodes: "authors" });
    expect([after.theme, after.nodes, after.curves, after.darkTheme, after.ownThemes]).toEqual(["light", "authors", "tight", "own-1", [teal]]);
    expect(changes.map(({ label }) => label)).toEqual(["Theme", "Accent colour", "Commits on the graph"]);
  });

  it("is said as Settings does, with the accent's colours", () => {
    const { changes } = plan({ theme: "dark" }, { theme: "dark", darkTheme: "catppuccin-mocha" });
    expect(changes).toEqual([
      { label: "Theme", from: "Tributary Dark", to: "Mocha" },
      { label: "Accent colour", from: "Azure", to: "Mauve", colours: { from: "#1fb5ff", to: "#cba6f7" } },
    ]);
  });

  it("says each theme once: the one in use, and the other one for when the system changes", () => {
    const there = { theme: "dark", darkTheme: "catppuccin-mocha", lightTheme: "catppuccin-latte" };
    expect(said(plan({ theme: "dark" }, there)).slice(0, 2)).toEqual(["Theme: Tributary Dark → Mocha", "When your system is light: Tributary Light → Latte"]);
    expect(said(plan({ theme: "system" }, { ...there, theme: "system" })).slice(0, 2)).toEqual(["When your system is light: Tributary Light → Latte", "When your system is dark: Tributary Dark → Mocha"]);
  });

  it("says that a colour of a theme that isn't in use changes, without which", () => {
    const [change] = plan({ theme: "dark" }, { ...DEFAULT_APPEARANCE, theme: "dark", accents: { "tributary-light": "#e11d48" } }).changes;
    expect(change).toEqual({ label: "Other themes' accent colours" });
  });

  it("says every other choice when it changes", () => {
    const there = { branchColours: "kinds", mainNames: ["trunk"], mainColour: "#ff0000", lanes: "custom", customLanes: ["#111111", "#222222"], checkColors: { failure: "#ff00ff" }, kinds: [], otherColour: "#00ff00", shades: !DEFAULT_APPEARANCE.shades, nodes: "dots", ciDots: "halo", curves: "round", diffColors: "blue-orange" };
    const labels = plan({}, there).changes.map(({ label }) => label);
    expect(labels).toEqual(["Branch colours", "Main branch", "Main's colour", "Other branches", "Your graph colours", "Kinds of branches", "Everything else's colour", "Shades", "Commits on the graph", "Checks on dots", "Graph line bends", "Added and removed lines", "Checks' colours"]);
  });

  it("changes nothing when there is none, or it can't be read", () => {
    for (const nothing of [undefined, null, 3, "x", [], {}]) {
      const { added, changes, before, after } = plan({ theme: "dark", ownThemes: [teal] }, nothing);
      expect([added, changes]).toEqual([[], []]);
      expect(after).toEqual(before);
    }
    // Nor is anything here needed: it's then as it is to begin with.
    for (const nothing of [undefined, null, 3, "x", { ownThemes: 5 }]) expect(plan(nothing, { theme: "light" }).before).toEqual(normalizeAppearance(null));
  });
});
