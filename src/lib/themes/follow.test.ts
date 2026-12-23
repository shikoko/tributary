import { describe, expect, it } from "vitest";
import { contrast, parseHex, rgbToHsl, type Rgb } from "../colourMath";
import { BUILT_IN, builtInLook } from "./builtIn";
import { readRole, setRole } from "./channels";
import { follow, isDark, lowest, madeReadable } from "./follow";
import { READ_ON } from "./roles";
import type { Look, MainColour } from "./types";

const look = (id: (typeof BUILT_IN)[number]["id"]) => builtInLook(id, undefined, "green-red");
const against = (theme: Look, a: string, b: string) => contrast(parseHex(readRole(theme.roles, a)) as Rgb, parseHex(readRole(theme.roles, b)) as Rgb);
const hue = (theme: Look, role: string) => rgbToHsl(parseHex(readRole(theme.roles, role)) as Rgb)[0];
/** How far two hues are from each other, in degrees round the colour wheel. */
const between = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

describe("a theme following its main colours", () => {
  it("stays as it is with none changed", () => {
    for (const { id } of BUILT_IN) expect(follow(look(id), {}, false)).toBe(look(id));
  });

  it("stays as it is with the background and text it had", () => {
    for (const { id } of BUILT_IN) {
      const { roles } = look(id);
      const same = follow(look(id), { background: roles["--bg"], text: roles["--text"] }, false);
      // (Rounded to whole colours on the way, so a step off at most.)
      const moved = Object.keys(roles).filter((role) => {
        const [before, after] = [parseHex(readRole(roles, role))!, parseHex(readRole(same.roles, role))!];
        return before.some((value, index) => Math.abs(value - after[index]) > 1);
      });
      expect([id, moved]).toEqual([id, []]);
    }
  });

  it("moves the panels, borders and quieter text with a new background", () => {
    const before = look("tributary-dark");
    const after = follow(before, { background: "#0b2230" }, false);
    expect(after.roles["--bg"]).toBe("#0b2230");
    expect(after.roles["--bg-rgb"]).toBe("11 34 48");
    // Everything around it turns blue with it, and stays as far from it as it was.
    for (const role of ["--bg-panel", "--bg-raised", "--bg-selected", "--border-strong", "--chrome"]) {
      expect(after.roles[role]).not.toBe(before.roles[role]);
      expect(between(hue(after, role), hue(after, "--bg"))).toBeLessThan(15);
      expect(Math.abs(against(after, role, "--bg") - against(before, role, "--bg"))).toBeLessThan(0.35);
    }
    // The coloured things keep their colours.
    expect(after.roles["--success"]).toBe(before.roles["--success"]);
    expect(after.roles["--accent"]).toBe(before.roles["--accent"]);
  });

  it("turns light with a light background, and dark with a dark one", () => {
    const light = follow(look("catppuccin-mocha"), { background: "#fff4e0" }, false);
    expect(light.dark).toBe(false);
    expect(isDark(light.roles["--bg-panel"])).toBe(false);
    // Text the theme had would be lost on it: it gets some that reads.
    expect(against(light, "--text", "--bg")).toBeGreaterThan(7);
    expect(light.roles["--shadow"]).toBe(look("tributary-light").roles["--shadow"]);
    const dark = follow(look("tributary-light"), { background: "#101820" }, false);
    expect(dark.dark).toBe(true);
    expect(against(dark, "--text", "--bg")).toBeGreaterThan(7);
  });

  it("keeps the text you picked, even one that's hard to read", () => {
    const after = follow(look("tributary-dark"), { text: "#30343c" }, false);
    expect(after.roles["--text"]).toBe("#30343c");
  });

  it("turns what goes with added, removed and warnings to their new hues", () => {
    const cases: [MainColour, string, string[], string[]][] = [
      ["added", "#3aa0ff", ["--success", "--check-success", "--added", "--success-text"], ["--danger", "--warning", "--accent"]],
      ["removed", "#b14cff", ["--danger", "--danger-solid", "--removed", "--check-failure"], ["--success", "--warning", "--accent"]],
      ["warnings", "#ff62c0", ["--warning", "--warning-text", "--check-pending"], ["--success", "--danger", "--accent"]],
    ];
    for (const { id } of BUILT_IN) {
      for (const [main, colour, turned, still] of cases) {
        const after = follow(look(id), { [main]: colour }, false);
        expect(after.roles[turned[0]]).toBe(colour);
        for (const role of turned) expect([id, main, role, between(hue(after, role), rgbToHsl(parseHex(colour) as Rgb)[0]) < 30]).toEqual([id, main, role, true]);
        for (const role of still) expect(after.roles[role]).toBe(look(id).roles[role]);
      }
    }
  });

  it("leaves blue and orange lines alone, which don't follow what passed or failed", () => {
    const before = builtInLook("tributary-dark", undefined, "blue-orange");
    const after = follow(before, { added: "#ff00ff", removed: "#00ffff" }, true);
    for (const role of ["--added", "--removed", "--added-number", "--removed-number"]) expect(after.roles[role]).toBe(before.roles[role]);
  });

  it("keeps every text readable, whatever the background", () => {
    const backgrounds = ["#000000", "#ffffff", "#2b1d3a", "#003b2f", "#7a7a7a", "#fbf1c7", "#c0392b", "#1fb5ff", "#fdf6e3", "#282a36"];
    for (const { id } of BUILT_IN) {
      for (const background of backgrounds) {
        const after = follow(look(id), { background }, false);
        const weak = Object.keys(READ_ON).filter((role) => {
          // As good as it was, or as good as it gets on both ends of the surfaces.
          const wanted = Math.min(4.5, lowest(look(id).roles, role));
          return lowest(after.roles, role) < wanted - 0.02 && lowest(after.roles, role) < lowest(after.roles, "--text") - 0.02;
        });
        expect([id, background, weak]).toEqual([id, background, []]);
      }
    }
  });

  it("keeps the graph's lines apart from the list behind them", () => {
    for (const { id } of BUILT_IN) {
      for (const background of ["#ffffff", "#000000", "#fbf1c7", "#ffb000"]) {
        const after = follow(look(id), { background }, false);
        const lost = [after.branches.main, ...after.lanes].filter((colour) => contrast(parseHex(colour)!, parseHex(background)!) < 1.5);
        expect([id, background, lost]).toEqual([id, background, []]);
      }
    }
  });
});

describe("making text readable", () => {
  it("moves it only as far as it needs, and keeps its hue", () => {
    const roles = { ...look("tributary-dark").roles };
    setRole(roles, "--danger-text", "#7a2030");
    expect(lowest(roles, "--danger-text")).toBeLessThan(4.5);
    const fixed = madeReadable(roles, "--danger-text");
    setRole(roles, "--danger-text", fixed);
    expect(lowest(roles, "--danger-text")).toBeGreaterThanOrEqual(4.5);
    expect(lowest(roles, "--danger-text")).toBeLessThan(4.8);
    expect(between(rgbToHsl(parseHex(fixed) as Rgb)[0], rgbToHsl([0x7a, 0x20, 0x30])[0])).toBeLessThan(10);
  });

  it("leaves text that reads already", () => {
    const { roles } = look("tributary-light");
    expect(madeReadable(roles, "--text")).toBe(roles["--text"]);
  });
});

describe("a colour's channels", () => {
  it("change with it, and see-through colours stay as see-through", () => {
    const roles = { ...look("tributary-dark").roles };
    setRole(roles, "--danger", "#aa0000");
    expect(roles["--danger-rgb"]).toBe("170 0 0");
    setRole(roles, "--shadow", "#112233");
    expect(roles["--shadow"]).toBe("rgba(17, 34, 51, 0.45)");
    expect(roles["--shadow-strong"]).toBe("rgba(17, 34, 51, 0.55)");
    expect(readRole(roles, "--shadow")).toBe("#112233");
    setRole(roles, "--pink", "#ff0099");
    expect(roles["--pink-rgb"]).toBe("255 0 153");
    expect(readRole(roles, "--pink")).toBe("#ff0099");
    setRole(roles, "--safe-text", "#00ff00");
    expect(roles["--safe-rgb"]).toBe("0 255 0");
  });

  it("aren't touched by something that isn't a colour", () => {
    const roles = { ...look("tributary-dark").roles };
    setRole(roles, "--danger", "red");
    expect(roles).toEqual(look("tributary-dark").roles);
  });
});
