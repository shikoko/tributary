// The website's copy of the themes (site/js/app-themes.js, written by `npm run site:themes`)
// against the app's: the same names, colours and text.
import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE } from "../appearance";
import { contrast, parseHex, type Rgb } from "../colourMath";
import { accentsOf, BUILT_IN } from "./builtIn";
import { lookOf } from "./look";
import * as app from "./site";
import { readTheme } from "./text";
import type { OwnTheme } from "./types";

const FILE = "../../../site/js/app-themes.js";
const site = (await import(/* @vite-ignore */ FILE)) as typeof app;
const STALE = "site/js/app-themes.js is out of date: run `npm run site:themes`";

const CHANGES: OwnTheme["main"][] = [
  {},
  { accent: "#2fd07a" },
  { background: "#1b2b26" },
  { background: "#fbf3e4", text: "#46382c" },
  { background: "#0b0b0b", accent: "#ff6a45", added: "#4f7326", removed: "#b23a2c", warnings: "#96610f" },
];
const OWN: OwnTheme[] = BUILT_IN.flatMap(({ id, name }) => CHANGES.map((main, index) => ({ id: `own-${index}`, name: `My ${name}`, start: id, main, set: {}, aside: [] })));

describe("the website's copy of the themes", () => {
  it("has the same names in it as the app's, and nothing else", () => {
    expect(Object.keys(site).sort(), STALE).toEqual(Object.keys(app).sort());
    expect(site.BUILT_IN, STALE).toEqual(app.BUILT_IN);
    expect(site.MAIN_COLOURS, STALE).toEqual(app.MAIN_COLOURS);
  });

  it.each(BUILT_IN.map((theme) => theme.id))("has every colour of %s, with each of its accents", (id) => {
    expect(site.accentsOf(id), STALE).toEqual(accentsOf(id));
    for (const accent of [undefined, ...accentsOf(id).map(({ color }) => color)]) {
      expect(site.builtInLook(id, accent, "green-red"), STALE).toEqual(app.builtInLook(id, accent, "green-red"));
    }
  });

  it("works out a theme of your own as the app does", () => {
    for (const theme of OWN) {
      expect(site.ownLook(theme), STALE).toEqual(app.ownLook(theme));
      const { roles, lanes, dark } = lookOf({ ...DEFAULT_APPEARANCE, ownThemes: [theme] }, theme.id);
      expect(roles).toMatchObject(app.ownLook(theme).roles);
      expect({ lanes, dark }).toEqual({ lanes: app.ownLook(theme).lanes, dark: app.ownLook(theme).dark });
    }
  });

  it("writes a theme as text the app reads", () => {
    for (const theme of OWN) {
      expect(site.themeText(theme), STALE).toBe(app.themeText(theme));
      expect(readTheme(site.themeText(theme))).toMatchObject({ name: theme.name, start: theme.start, main: theme.main });
    }
    expect(site.themeFileName("My Mocha: 2")).toBe(app.themeFileName("My Mocha: 2"));
  });
});

describe("asText", () => {
  it("makes each of the graph's colours read on the theme's background", () => {
    const rgb = (hex: string) => parseHex(hex) as Rgb;
    for (const { id } of BUILT_IN) {
      const { roles, lanes } = app.builtInLook(id, undefined, "green-red");
      for (const lane of lanes) expect(contrast(rgb(app.asText(lane, roles["--chrome"], roles["--text"])), rgb(roles["--chrome"]))).toBeGreaterThanOrEqual(4.45);
    }
  });

  it("leaves a colour that reads as it is", () => {
    expect(app.asText("#1fb5ff", "#101216", "#e4e7ee")).toBe("#1fb5ff");
  });
});
