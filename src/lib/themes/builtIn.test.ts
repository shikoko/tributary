import { describe, expect, it } from "vitest";
import { contrast, parseHex, type Rgb } from "../colourMath";
import { DEFAULT_ACCENT } from "../palettes";
import { accentOf, accentsOf, BUILT_IN, builtInLook, DEFAULT_THEMES, isBuiltIn } from "./builtIn";
import { readRole } from "./channels";
import { isDark } from "./follow";
import { GROUPS, LANES, MAIN_COLOURS, READ_ON, ROLES } from "./roles";
import { TRIBUTARY } from "./tributary";

const looks = BUILT_IN.map((theme) => ({ theme, look: builtInLook(theme.id, undefined, "green-red") }));

describe("the themes that come with Tributary", () => {
  it("are Tributary's two and Catppuccin's four", () => {
    expect(BUILT_IN.map((theme) => [theme.by ?? "Tributary", theme.name, theme.dark])).toEqual([
      ["Tributary", "Tributary Light", false],
      ["Catppuccin", "Latte", false],
      ["Tributary", "Tributary Dark", true],
      ["Catppuccin", "Frappé", true],
      ["Catppuccin", "Macchiato", true],
      ["Catppuccin", "Mocha", true],
    ]);
  });

  it("each give every colour the app has, so none stays from the theme before", () => {
    const all = Object.keys(TRIBUTARY.dark).sort();
    for (const { theme, look } of looks) expect([theme.id, all.filter((role) => !(role in look.roles))]).toEqual([theme.id, []]);
    const [first, ...others] = looks.map(({ look }) => Object.keys(look.roles).sort());
    for (const keys of others) expect(keys).toEqual(first);
  });

  it("each are dark or light as they say", () => {
    for (const { theme, look } of looks) {
      expect([theme.id, look.dark]).toEqual([theme.id, theme.dark]);
      expect([theme.id, isDark(look.roles["--bg"])]).toEqual([theme.id, theme.dark]);
    }
    expect(BUILT_IN.find((theme) => theme.id === DEFAULT_THEMES.dark)?.dark).toBe(true);
    expect(BUILT_IN.find((theme) => theme.id === DEFAULT_THEMES.light)?.dark).toBe(false);
  });

  it("each have enough different lane colours, none of them main's", () => {
    for (const { theme, look } of looks) {
      expect([theme.id, look.lanes.length >= LANES]).toEqual([theme.id, true]);
      expect(new Set(look.lanes).size).toBe(look.lanes.length);
    }
  });

  it("keep the same channels as their colours", () => {
    for (const { theme, look } of looks) {
      const apart = Object.keys(look.roles)
        .filter((role) => `${role}-rgb` in look.roles && look.roles[role].startsWith("#"))
        .filter((role) => parseHex(look.roles[role])!.join(" ") !== look.roles[`${role}-rgb`])
        // The light theme's notices are on a brighter yellow than their icons.
        .filter((role) => theme.id !== "tributary-light" || role !== "--notice");
      expect([theme.id, apart]).toEqual([theme.id, []]);
    }
  });

  it("are Catppuccin's own colours, from its palette", () => {
    const mocha = builtInLook("catppuccin-mocha", undefined, "green-red").roles;
    expect([mocha["--bg"], mocha["--text"], mocha["--accent"], mocha["--success"], mocha["--danger"]]).toEqual(["#1e1e2e", "#cdd6f4", "#cba6f7", "#a6e3a1", "#f38ba8"]);
    expect(builtInLook("catppuccin-frappe", undefined, "green-red").roles["--bg"]).toBe("#303446");
    expect(builtInLook("catppuccin-macchiato", undefined, "green-red").roles["--bg"]).toBe("#24273a");
    const latte = builtInLook("catppuccin-latte", undefined, "green-red").roles;
    expect([latte["--bg"], latte["--accent"]]).toEqual(["#eff1f5", "#8839ef"]);
  });

  it("offer accents, the usual one among them, each with a name of its own", () => {
    for (const { id } of BUILT_IN) {
      const accents = accentsOf(id);
      expect(accents.map((accent) => accent.color)).toContain(accentOf(id));
      expect(new Set(accents.map((accent) => accent.name)).size).toBe(accents.length);
    }
    expect(accentOf("tributary-dark")).toBe(DEFAULT_ACCENT);
  });

  it("take another accent, in everything drawn in it", () => {
    const usual = builtInLook("catppuccin-mocha", undefined, "green-red").roles;
    const teal = builtInLook("catppuccin-mocha", "#94e2d5", "green-red").roles;
    expect(teal["--accent"]).toBe("#94e2d5");
    expect(teal["--accent-rgb"]).toBe("148 226 213");
    for (const role of ["--accent-fill", "--accent-text", "--accent-ink"]) expect(teal[role]).not.toBe(usual[role]);
    // And nothing else.
    expect(teal["--bg"]).toBe(usual["--bg"]);
    expect(teal["--danger"]).toBe(usual["--danger"]);
  });

  it("draw changed lines in blue and orange when asked", () => {
    for (const { id } of BUILT_IN) {
      const [green, red] = ["--added", "--removed"].map((role) => readRole(builtInLook(id, undefined, "green-red").roles, role));
      const blueOrange = builtInLook(id, undefined, "blue-orange").roles;
      const [r, g, b] = parseHex(readRole(blueOrange, "--added")) as Rgb;
      expect([id, b > r && b >= g]).toEqual([id, true]);
      const [r2, g2, b2] = parseHex(readRole(blueOrange, "--removed")) as Rgb;
      expect([id, r2 > g2 && g2 > b2]).toEqual([id, true]);
      expect([green, red]).not.toContain(readRole(blueOrange, "--added"));
    }
  });

  it("aren't mistaken for one of yours", () => {
    expect(isBuiltIn("catppuccin-mocha")).toBe(true);
    expect(isBuiltIn("own-1")).toBe(false);
    expect(isBuiltIn("")).toBe(false);
  });
});

describe("the colours people can change", () => {
  it("are each in one group, and there in every theme", () => {
    expect(new Set(ROLES).size).toBe(ROLES.length);
    for (const { look } of looks) {
      const { roles } = look;
      expect(ROLES.filter((role) => !/^--lane-/.test(role) && !(role in roles) && !(`${role}-rgb` in roles))).toEqual([]);
    }
  });

  it("are all of them: what's left over goes with one of them", () => {
    // Other strengths and other names of a colour in the list, or drawn from it.
    const together = ["--shadow-strong", "--scrim-soft", "--safe-rgb", "--on-danger", "--overlay-rgb", "--logo-ink", "--logo-tile-top", "--logo-tile-bottom", "--teal", "--accent-soft-text"];
    const left = Object.keys(TRIBUTARY.dark).filter((role) => !ROLES.includes(role) && !ROLES.includes(role.replace(/-rgb$/, "")) && !together.includes(role) && !together.includes(role.replace(/-rgb$/, "")));
    expect(left).toEqual([]);
  });

  it("have the main ones among them", () => {
    for (const { role } of MAIN_COLOURS) expect(ROLES).toContain(role);
    expect(GROUPS.map((group) => group.id)).toEqual(["window", "text", "accent", "graph", "lines", "code", "checks", "messages", "team"]);
  });

  it("know what each text is read on", () => {
    for (const [text, behind] of Object.entries(READ_ON)) {
      expect(text in TRIBUTARY.dark || `${text}-rgb` in TRIBUTARY.dark || text.startsWith("--accent") || text.startsWith("--on-accent")).toBe(true);
      expect(behind.length).toBeGreaterThan(0);
    }
    const { roles } = looks[2].look;
    expect(contrast(parseHex(readRole(roles, "--text"))!, parseHex(readRole(roles, "--bg"))!)).toBeGreaterThan(12);
  });
});
