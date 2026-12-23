import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, normalizeAppearance, type Appearance } from "../appearance";
import { LANE_PALETTES } from "../palettes";
import { builtInLook } from "./builtIn";
import {
  accentIn, canAdd, changeColour, changeMain, chooseTheme, colourOf, copyTheme, fixColours, followSystem, hardToRead, isChanged, isChosen, pickAccent, pickCheckColours, pickDiffColours,
  pickLanes, pickMainColour, putAllBack, removeTheme, renameTheme, type Changed,
} from "./change";
import { kindOf, lookFor, lookOf, lookStyle, ownTheme, startOf, themeFor } from "./look";
import { MAX_OWN_THEMES } from "./own";

const mocha = chooseTheme(DEFAULT_APPEARANCE, "catppuccin-mocha");
/** The settings hold together: they come back from being saved as they are. */
const saved = (appearance: Appearance) => expect(normalizeAppearance(JSON.parse(JSON.stringify(appearance)))).toEqual(appearance);

describe("choosing a theme", () => {
  it("uses it, and turns the window dark or light with it", () => {
    expect([mocha.theme, mocha.darkTheme]).toEqual(["dark", "catppuccin-mocha"]);
    const latte = chooseTheme(mocha, "catppuccin-latte");
    expect([latte.theme, latte.lightTheme, latte.darkTheme]).toEqual(["light", "catppuccin-latte", "catppuccin-mocha"]);
    expect(isChosen(latte, "catppuccin-latte")).toBe(true);
    // The dark one is remembered, but isn't in use.
    expect(isChosen(latte, "catppuccin-mocha")).toBe(false);
    saved(latte);
  });

  it("following the system, chooses it for when the system is as light or dark as it is", () => {
    const following = followSystem(mocha, true, "dark");
    const latte = chooseTheme(following, "catppuccin-latte");
    expect(latte.theme).toBe("system");
    expect(isChosen(latte, "catppuccin-latte") && isChosen(latte, "catppuccin-mocha")).toBe(true);
    expect(isChosen(latte, "tributary-dark")).toBe(false);
    expect(lookFor(latte, "dark").roles["--bg"]).toBe("#1e1e2e");
    expect(lookFor(latte, "light").roles["--bg"]).toBe("#eff1f5");
    // Not following any more, the window stays as it was.
    expect(followSystem(latte, false, "light").theme).toBe("light");
  });

  it("changes every colour, with the graph's, the branches' and the pictures'", () => {
    const look = lookFor(mocha, "dark");
    expect(look.lanes[0]).toBe("#89b4fa");
    expect(look.branches.main).not.toBe(lookFor(DEFAULT_APPEARANCE, "dark").branches.main);
    expect(look.avatars).not.toEqual(lookFor(DEFAULT_APPEARANCE, "dark").avatars);
    expect(look.roles["--lane-main"]).toBe(look.branches.main);
    expect(look.roles["--lane-0"]).toBe(look.lanes[0]);
  });

  it("gives an element a theme's colours, whichever the window has", () => {
    const style = lookStyle(lookOf(DEFAULT_APPEARANCE, "catppuccin-latte"));
    expect(style["--bg"]).toBe("#eff1f5");
    expect(style.colorScheme).toBe("light");
  });
});

describe("the accent", () => {
  it("is each theme's own, but Tributary's two share one", () => {
    const pink = pickAccent(DEFAULT_APPEARANCE, "dark", "#ff4f9a");
    expect([accentIn(pink, "dark"), accentIn(pink, "light")]).toEqual(["#ff4f9a", "#ff4f9a"]);
    const teal = pickAccent(mocha, "dark", "#94e2d5");
    expect(accentIn(teal, "dark")).toBe("#94e2d5");
    expect(teal.accent).toBe(DEFAULT_APPEARANCE.accent);
    expect(accentIn(chooseTheme(teal, "catppuccin-frappe"), "dark")).toBe("#ca9ee6");
    saved(teal);
  });

  it("of a theme of yours is changed in it", () => {
    const { appearance, id } = copyTheme(mocha, "catppuccin-mocha");
    const teal = pickAccent(appearance, "dark", "#94e2d5");
    expect(ownTheme(teal, id)?.main.accent).toBe("#94e2d5");
    expect(teal.accents).toEqual({});
  });
});

describe("changing a colour", () => {
  it("of a built-in theme makes your own copy of it, and uses that", () => {
    const { appearance, id } = changeColour(mocha, "catppuccin-mocha", "--bg-panel", "#101010");
    const own = ownTheme(appearance, id)!;
    expect([own.name, own.start, own.set]).toEqual(["My Mocha", "catppuccin-mocha", { "--bg-panel": "#101010" }]);
    expect(themeFor(appearance, "dark")).toBe(id);
    expect(startOf(appearance, "dark")).toBe("catppuccin-mocha");
    expect(lookOf(appearance, id).roles["--bg-panel"]).toBe("#101010");
    // The built-in one is as it was, and so is the rest of the copy.
    expect(lookOf(appearance, "catppuccin-mocha").roles["--bg-panel"]).toBe("#181825");
    expect(lookOf(appearance, id).roles["--text"]).toBe("#cdd6f4");
    saved(appearance);
  });

  it("of one of yours changes that one", () => {
    const first = changeColour(mocha, "catppuccin-mocha", "--bg-panel", "#101010");
    const second = changeColour(first.appearance, first.id, "--text", "#ffffff");
    expect(second.id).toBe(first.id);
    expect(second.appearance.ownThemes).toHaveLength(1);
    expect(isChanged(ownTheme(second.appearance, second.id), "--text")).toBe(true);
    const back = changeColour(second.appearance, second.id, "--text", null);
    expect(colourOf(back.appearance, back.id, "--text")).toBe("#cdd6f4");
    expect(isChanged(ownTheme(back.appearance, back.id), "--text")).toBe(false);
    expect(colourOf(back.appearance, back.id, "--bg-panel")).toBe("#101010");
  });

  it("changes single lanes and main's colour in the graph", () => {
    let changed: Changed = changeColour(mocha, "catppuccin-mocha", "--lane-1", "#123456");
    changed = changeColour(changed.appearance, changed.id, "--lane-main", "#abcdef");
    const look = lookOf(changed.appearance, changed.id);
    expect(look.lanes.slice(0, 3)).toEqual(["#89b4fa", "#123456", "#a6e3a1"]);
    expect(look.branches.main).toBe("#abcdef");
    expect(look.roles["--lane-1"]).toBe("#123456");
    expect(look.roles["--lane-main"]).toBe("#abcdef");
    // The palette it started from isn't changed by it.
    expect(builtInLook("catppuccin-mocha", undefined, "green-red").lanes[1]).not.toBe("#123456");
  });

  it("keeps the accent chosen for the built-in theme in its copy", () => {
    const { appearance, id } = changeColour(pickAccent(mocha, "dark", "#94e2d5"), "catppuccin-mocha", "--text", "#ffffff");
    expect(lookOf(appearance, id).roles["--accent"]).toBe("#94e2d5");
    // A copy of the usual one has nothing changed in it.
    expect(ownTheme(copyTheme(mocha, "catppuccin-mocha").appearance, "own-1")?.main).toEqual({});
  });

  it("names each copy differently, and numbers it so none is another's", () => {
    const one = copyTheme(mocha, "catppuccin-mocha");
    const two = copyTheme(one.appearance, "catppuccin-mocha");
    const three = copyTheme(two.appearance, two.id);
    expect(three.appearance.ownThemes.map((theme) => theme.name)).toEqual(["My Mocha", "My Mocha 2", "My Mocha 3"]);
    const without = removeTheme(three.appearance, "own-1");
    const four = copyTheme(without, "catppuccin-latte");
    expect(new Set(four.appearance.ownThemes.map((theme) => theme.id)).size).toBe(3);
    saved(four.appearance);
  });

  it("copies one of yours with what you changed in it", () => {
    const one = changeColour(mocha, "catppuccin-mocha", "--text", "#ffffff");
    const two = copyTheme(one.appearance, one.id);
    const changed = changeColour(two.appearance, two.id, "--text", "#eeeeee");
    expect(colourOf(changed.appearance, one.id, "--text")).toBe("#ffffff");
    expect(colourOf(changed.appearance, two.id, "--text")).toBe("#eeeeee");
  });

  it("makes no more than there can be", () => {
    let appearance = mocha;
    for (let count = 0; count < MAX_OWN_THEMES; count++) appearance = copyTheme(appearance, "catppuccin-mocha").appearance;
    expect(canAdd(appearance)).toBe(false);
    const next = changeColour(appearance, "catppuccin-latte", "--text", "#000000");
    expect(next).toEqual({ appearance, id: "catppuccin-latte" });
  });
});

describe("changing a main colour", () => {
  it("takes the rest with it, and lets go of the same colour set on its own", () => {
    const single = changeColour(mocha, "catppuccin-mocha", "--danger", "#111111");
    const main = changeMain(single.appearance, single.id, "removed", "#ff0000");
    const { roles } = lookOf(main.appearance, main.id);
    expect(roles["--danger"]).toBe("#ff0000");
    expect(roles["--check-failure"]).toBe("#ff0000");
    expect(ownTheme(main.appearance, main.id)?.set).toEqual({});
    const back = changeMain(main.appearance, main.id, "removed", null);
    expect(lookOf(back.appearance, back.id).roles).toEqual(lookOf(mocha, "catppuccin-mocha").roles);
  });

  it("leaves the single colours you set", () => {
    const single = changeColour(mocha, "catppuccin-mocha", "--danger-text", "#ffeeee");
    const main = changeMain(single.appearance, single.id, "removed", "#ff0000");
    expect(lookOf(main.appearance, main.id).roles["--danger-text"]).toBe("#ffeeee");
  });

  it("from dark to light, the window turns light with it, and the theme before takes the dark one's place", () => {
    const own = copyTheme(mocha, "catppuccin-mocha");
    const light = changeMain(own.appearance, own.id, "background", "#fff4e0").appearance;
    expect(kindOf(light, own.id)).toBe("light");
    expect([light.theme, light.lightTheme, light.darkTheme]).toEqual(["light", own.id, "catppuccin-mocha"]);
    saved(light);
    // And back again.
    const dark = changeMain(light, own.id, "background", null).appearance;
    expect([dark.theme, dark.darkTheme, dark.lightTheme]).toEqual(["dark", own.id, "tributary-light"]);
    saved(dark);
  });
});

describe("putting back, renaming and deleting", () => {
  const own = changeMain(changeColour(mocha, "catppuccin-mocha", "--text", "#ffffff").appearance, "own-1", "accent", "#94e2d5");

  it("puts all its colours back", () => {
    const back = putAllBack(own.appearance, own.id);
    expect(lookOf(back.appearance, back.id)).toEqual(lookOf(mocha, "catppuccin-mocha"));
    expect(ownTheme(back.appearance, back.id)?.name).toBe("My Mocha");
  });

  it("renames it", () => {
    const named = renameTheme(own.appearance, own.id, "Evening");
    expect(ownTheme(named, own.id)?.name).toBe("Evening");
    expect(renameTheme(named, own.id, "x".repeat(99)).ownThemes[0].name).toHaveLength(40);
  });

  it("deletes it, and goes back to the one it's made from", () => {
    const without = removeTheme(own.appearance, own.id);
    expect([without.ownThemes, without.darkTheme]).toEqual([[], "catppuccin-mocha"]);
    expect(removeTheme(without, "catppuccin-mocha")).toBe(without);
    saved(without);
  });

  it("deletes one that isn't in use without changing the one that is", () => {
    const latte = chooseTheme(own.appearance, "tributary-dark");
    expect(removeTheme(latte, own.id).darkTheme).toBe("tributary-dark");
  });
});

describe("what's chosen in Settings, over a theme of yours", () => {
  const own = changeColour(changeColour(mocha, "catppuccin-mocha", "--lane-0", "#123456").appearance, "own-1", "--check-failure", "#654321").appearance;

  it("shows the graph's palette, and the theme's own again after", () => {
    expect(lookFor(own, "dark").lanes[0]).toBe("#123456");
    const soft = pickLanes(own, "dark", { lanes: "soft" });
    expect(lookFor(soft, "dark").lanes).toEqual(LANE_PALETTES.soft.dark);
    expect(isChanged(ownTheme(soft, "own-1"), "--lane-0")).toBe(false);
    saved(soft);
    expect(lookFor(pickLanes(soft, "dark", { lanes: "vivid" }), "dark").lanes[0]).toBe("#123456");
    // Changed in the theme while the palette shows, it's what shows.
    const again = changeColour(soft, "own-1", "--lane-0", "#777777").appearance;
    expect(lookFor(again, "dark").lanes.slice(0, 2)).toEqual(["#777777", LANE_PALETTES.soft.dark[1]]);
  });

  it("shows the checks' colours, and the theme's own again after", () => {
    const blue = pickCheckColours(own, "dark", { failure: "#0000ff" });
    expect(lookFor(blue, "dark").roles["--check-failure"]).toBe("#0000ff");
    expect(lookFor(pickCheckColours(blue, "dark", {}), "dark").roles["--check-failure"]).toBe("#654321");
    // One for another state leaves this one.
    expect(lookFor(pickCheckColours(own, "dark", { pending: "#0000ff" }), "dark").roles["--check-failure"]).toBe("#654321");
  });

  it("shows main's colour, and blue and orange lines", () => {
    const main = changeColour(own, "own-1", "--lane-main", "#ffffff").appearance;
    expect(lookFor(pickMainColour(main, "dark", "#00ff00"), "dark").branches.main).toBe("#00ff00");
    const added = changeColour(own, "own-1", "--added", "#00ff00").appearance;
    const blueOrange = pickDiffColours(added, "dark", "blue-orange");
    expect(lookFor(blueOrange, "dark").roles["--added"]).toBe(lookOf(chooseTheme({ ...mocha, diffColors: "blue-orange" }, "catppuccin-mocha"), "catppuccin-mocha").roles["--added"]);
    expect(lookFor(pickDiffColours(blueOrange, "dark", "green-red"), "dark").roles["--added"]).toBe("#00ff00");
  });

  it("works the same with a built-in theme", () => {
    expect(lookFor(pickLanes(mocha, "dark", { lanes: "safe" }), "dark").lanes).toEqual(LANE_PALETTES.safe.dark);
    expect(pickMainColour(mocha, "dark", "#00ff00").ownThemes).toEqual([]);
  });
});

describe("text that's hard to read", () => {
  it("is found in a theme of yours, and fixed", () => {
    const { appearance, id } = changeColour(mocha, "catppuccin-mocha", "--text-muted", "#3a3a4a");
    expect(hardToRead(appearance, id)).toEqual(["--text-muted"]);
    const fixed = fixColours(appearance, id, ["--text-muted"]);
    expect(hardToRead(fixed.appearance, id)).toEqual([]);
    expect(colourOf(fixed.appearance, id, "--text-muted")).not.toBe("#3a3a4a");
  });

  it("isn't found in the themes that come with Tributary, or a copy of one", () => {
    expect(hardToRead(mocha, "catppuccin-mocha")).toEqual([]);
    const { appearance, id } = copyTheme(mocha, "tributary-light");
    expect(hardToRead(appearance, id)).toEqual([]);
  });
});
