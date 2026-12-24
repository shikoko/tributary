import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, normalizeAppearance } from "../appearance";
import { freeId, MAX_OWN_THEMES, MAX_THEME_NAME, ownIsDark, ownThemes, unusedName } from "./own";
import type { OwnTheme } from "./types";

const mine: OwnTheme = { id: "own-1", name: "My Mocha", start: "catppuccin-mocha", main: { accent: "#94e2d5" }, set: { "--lane-main": "#fab387", "--bg-panel": "#111111" }, aside: ["--lane-main"] };

describe("themes of your own, read back from the settings", () => {
  it("come back as they were saved", () => {
    expect(ownThemes(JSON.parse(JSON.stringify([mine])))).toEqual([mine]);
  });

  it("are made whole when parts are missing", () => {
    expect(ownThemes([{ id: "own-1", start: "tributary-dark" }])).toEqual([{ id: "own-1", name: "", start: "tributary-dark", main: {}, set: {}, aside: [] }]);
  });

  it("leave out what isn't a theme", () => {
    const { id: _, ...nameless } = mine;
    const wrong = [null, 3, "own-1", {}, nameless, { ...mine, id: "catppuccin-mocha" }, { ...mine, start: "solarized" }, { ...mine, id: "" }];
    expect(ownThemes(wrong)).toEqual([]);
    for (const value of [undefined, null, {}, "themes", 7]) expect(ownThemes(value)).toEqual([]);
  });

  it("leave out colours that aren't, and ones there's no such part for", () => {
    const [theme] = ownThemes([{ ...mine, main: { accent: "teal", background: "#ABC", glow: "#ffffff" }, set: { "--bg-panel": "url(x)", "--text": "#FFF", "--font": "#000000", "--lane-3": 4 }, aside: ["--text", "--bg", 3] }]);
    expect(theme.main).toEqual({ background: "#aabbcc" });
    expect(theme.set).toEqual({ "--text": "#ffffff" });
    expect(theme.aside).toEqual(["--text"]);
  });

  it("keep one of each id, and a name that fits", () => {
    expect(ownThemes([mine, { ...mine, name: "Again" }]).map((theme) => theme.name)).toEqual(["My Mocha"]);
    expect(ownThemes([{ ...mine, name: "x".repeat(200) }])[0].name.length).toBe(MAX_THEME_NAME);
  });

  it("are all kept, even more than can be made here: importing settings can add to a full list", () => {
    const many = Array.from({ length: MAX_OWN_THEMES + 5 }, (_, index) => ({ ...mine, id: `own-${index}` }));
    expect(ownThemes(many).length).toBe(MAX_OWN_THEMES + 5);
  });

  it("get an id and a name no other has", () => {
    const named = (...names: string[]) => names.map((name, index) => ({ ...mine, id: `own-${index + 1}`, name }));
    expect(freeId([])).toBe("own-1");
    expect(freeId(named("a", "b"))).toBe("own-3");
    // The first of three was deleted: the next number after the count is taken.
    expect(freeId(named("a", "b", "c").slice(1))).toBe("own-4");
    expect(unusedName("My Mocha", [])).toBe("My Mocha");
    expect(unusedName("My Mocha", named("My Mocha"))).toBe("My Mocha 2");
    expect(unusedName("My Mocha", named("My Mocha", "My Mocha 2"))).toBe("My Mocha 3");
    expect(unusedName("My Mocha 2", named("My Mocha 2"))).toBe("My Mocha 3");
    // A year isn't a count.
    expect(unusedName("Terminal 1984", named("Terminal 1984"))).toBe("Terminal 1984 2");
    const long = "x".repeat(MAX_THEME_NAME);
    expect(unusedName(long, named(long)).length).toBeLessThanOrEqual(MAX_THEME_NAME);
  });

  it("are dark or light by their background", () => {
    expect(ownIsDark(mine)).toBe(true);
    expect(ownIsDark({ ...mine, main: { background: "#fafafa" } })).toBe(false);
    expect(ownIsDark({ ...mine, set: { "--bg": "#fafafa" } })).toBe(false);
    expect(ownIsDark({ ...mine, start: "catppuccin-latte" })).toBe(false);
  });
});

describe("the appearance settings", () => {
  it("from before there were themes look as they did", () => {
    const before = { theme: "system" as const, accent: "#ff4f9a", lanes: "soft" as const, diffColors: "blue-orange" as const };
    expect(normalizeAppearance(before)).toEqual({ ...DEFAULT_APPEARANCE, ...before });
    expect(normalizeAppearance({ theme: "light" }).lightTheme).toBe("tributary-light");
    expect(normalizeAppearance({}).darkTheme).toBe("tributary-dark");
  });

  it("keep the theme for dark and the one for light, yours too", () => {
    const light: OwnTheme = { ...mine, id: "own-2", start: "catppuccin-latte", main: {}, set: {}, aside: [] };
    const appearance = normalizeAppearance({ theme: "system", darkTheme: "own-1", lightTheme: "own-2", ownThemes: [mine, light] });
    expect([appearance.darkTheme, appearance.lightTheme]).toEqual(["own-1", "own-2"]);
    expect(normalizeAppearance(JSON.parse(JSON.stringify(appearance)))).toEqual(appearance);
  });

  it("go back to Tributary's own for a theme that's gone, or of the other kind", () => {
    expect(normalizeAppearance({ darkTheme: "own-9", lightTheme: "catppuccin-mocha" })).toEqual(DEFAULT_APPEARANCE);
    expect(normalizeAppearance({ darkTheme: 5 as unknown as string })).toEqual(DEFAULT_APPEARANCE);
  });

  it("keep an accent chosen for a theme, and drop its usual one", () => {
    expect(normalizeAppearance({ accents: { "catppuccin-mocha": "#94E2D5", "catppuccin-latte": "#8839ef", nord: "#88c0d0" } as never }).accents).toEqual({ "catppuccin-mocha": "#94e2d5" });
  });
});
