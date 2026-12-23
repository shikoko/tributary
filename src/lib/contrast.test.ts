import { describe, expect, it } from "vitest";
import { normalizeAppearance } from "./appearance";
import { contrast, parseHex, textOn } from "./colourMath";
import { accentsOf, BUILT_IN, builtInLook } from "./themes/builtIn";
import { lookOf } from "./themes/look";

// Every theme there is, and each with diffs in blue and orange, for red-green colour blindness.
const themes = Object.fromEntries(
  BUILT_IN.flatMap(({ id }) =>
    (["green-red", "blue-orange"] as const).map((diffColors) => [`${id}${diffColors === "blue-orange" ? " blue-orange" : ""}`, lookOf(normalizeAppearance({ diffColors }), id).roles]),
  ),
);

// What text sits on: the window and its panels, menus and cards, and rows pointed at or
// selected. (Not the moment a button is pressed.)
const SURFACES = ["--bg", "--bg-panel", "--bg-raised", "--bg-hover", "--bg-selected", "--chrome", "--chrome-raised"];
// Text, from the brightest grey down, and coloured text.
const GREYS = ["--text", "--text-secondary", "--text-muted", "--text-faint"];
const COLOURED = ["--accent-ink", "--accent-text", "--danger-strong-text", "--added-number", "--removed-number", "--syntax-comment"];

// Counts of added, changed and deleted files, and the colour they sit on a 13% tint of.
const COUNTS = [
  ["--added-ink", "--added"],
  ["--modified-ink", "--warning"],
  ["--deleted-ink", "--danger"],
];

// Text on a solid colour, and the colour (and its hover) it's on.
const ON_SOLID = [
  ["--on-danger-solid", "--danger-solid", "--danger-solid-hover"],
  ["--on-accent-fill", "--accent-fill", "--accent-fill-2"],
];

/** `text`'s lowest contrast on the surfaces, in `theme`. */
function lowest(theme: Record<string, string>, text: string): number {
  return Math.min(...SURFACES.map((surface) => contrast(parseHex(theme[text])!, parseHex(theme[surface])!)));
}

describe("the themes' text", () => {
  for (const [name, theme] of Object.entries(themes)) {
    // WCAG AA: 4.5 to 1 for text of the size most of the interface is.
    it(`reads on every surface, in the ${name} theme`, () => {
      const weak = [...GREYS, ...COLOURED].filter((text) => lowest(theme, text) < 4.5).map((text) => `${text} ${lowest(theme, text).toFixed(2)}`);
      expect(weak).toEqual([]);
    });

    it(`counts changed files readably, in the ${name} theme`, () => {
      const tint = (colour: string, surface: string) => parseHex(theme[colour])!.map((value, i) => value * 0.13 + parseHex(theme[surface])![i] * 0.87) as [number, number, number];
      const weak = COUNTS.filter(([ink, colour]) => SURFACES.some((surface) => contrast(parseHex(theme[ink])!, tint(colour, surface)) < 4.5)).map(([ink]) => ink);
      expect(weak).toEqual([]);
    });

    it(`reads on solid buttons, pointed at or not, in the ${name} theme`, () => {
      const weak = ON_SOLID.flatMap(([text, ...under]) =>
        under.filter((colour) => contrast(parseHex(theme[text])!, parseHex(theme[colour])!) < 4.5).map((colour) => `${text} on ${colour}`),
      );
      expect(weak).toEqual([]);
    });

    it(`reads code on added and removed lines, in the ${name} theme`, () => {
      // As diffs tint them (diff-threads.css).
      const line = (colour: string) => parseHex(theme[colour])!.map((value, i) => value * 0.1 + parseHex(theme["--bg"])![i] * 0.9) as [number, number, number];
      const code = Object.keys(theme).filter((role) => role.startsWith("--syntax-"));
      const weak = (["--added", "--removed"] as const).flatMap((side) =>
        ["--text", `${side}-number`, ...code].filter((ink) => contrast(parseHex(theme[ink])!, line(side)) < 4.5).map((ink) => `${ink} on ${side}`),
      );
      expect(code).toHaveLength(8);
      expect(weak).toEqual([]);
    });

    // WCAG 1.4.11: 3 to 1 for the parts of a control that say what it is.
    it(`shows a switch that's off, in the ${name} theme`, () => {
      expect(contrast(parseHex(theme["--knob"])!, parseHex(theme["--bg-raised"])!)).toBeGreaterThanOrEqual(3);
    });

    it(`steps down from text to faint, in the ${name} theme`, () => {
      const on = (text: string) => contrast(parseHex(theme[text])!, parseHex(theme["--bg"])!);
      for (let i = 1; i < GREYS.length; i++) expect(on(GREYS[i])).toBeLessThan(on(GREYS[i - 1]));
    });
  }

  it("reads in every accent a theme offers", () => {
    const weak = BUILT_IN.flatMap(({ id }) =>
      accentsOf(id).flatMap(({ name, color }) => {
        const { roles } = builtInLook(id, color, "green-red");
        const words = ["--accent-ink", "--accent-text"].filter((text) => lowest(roles, text) < 4.5);
        const buttons = ["--accent-fill", "--accent-fill-2"].filter((fill) => contrast(parseHex(roles["--on-accent-fill"])!, parseHex(roles[fill])!) < 4.5);
        return [...words, ...buttons].map((role) => `${id} ${name}: ${role}`);
      }),
    );
    expect(weak).toEqual([]);
  });

  it("reads on the main branch's label and on checks' badges", () => {
    const weak = BUILT_IN.flatMap(({ id }) => {
      const { roles, branches } = lookOf(normalizeAppearance({}), id);
      const pairs = [[textOn(branches.main), branches.main], ...["pending", "success", "failure"].map((state) => [roles[`--on-check-${state}`], roles[`--check-${state}`]])];
      return pairs.filter(([text, fill]) => contrast(parseHex(text)!, parseHex(fill)!) < 3).map(([text, fill]) => `${id}: ${text} on ${fill}`);
    });
    expect(weak).toEqual([]);
  });

  it("shows initials on every circle people's pictures are replaced by", () => {
    const weak = BUILT_IN.flatMap(({ id }) => {
      const { roles, avatars } = lookOf(normalizeAppearance({}), id);
      return avatars.filter((colour) => contrast(parseHex(roles["--on-bright"])!, parseHex(colour)!) < 4.5).map((colour) => `${id}: ${colour}`);
    });
    expect(weak).toEqual([]);
  });
});
