import { describe, expect, it } from "vitest";
import { BUILT_IN } from "./builtIn";
import { MAIN_COLOURS, ROLES } from "./roles";
import { isThemeFile, readTheme, SHARED_ID, themeFileName, themeText, withoutEnding } from "./text";
import type { OwnTheme } from "./types";

const lantern: OwnTheme = {
  id: "own-3",
  name: "Paper Lantern",
  start: "tributary-light",
  main: { background: "#fbf3e4", accent: "#a84a24" },
  set: { "--bg-panel": "#f4ead8", "--lane-1": "#3f7f3a" },
  aside: ["--lane-1"],
};
/** The theme as it's read again: with no place among yours, and nothing set aside. */
const read = { ...lantern, id: SHARED_ID, aside: [] };

describe("themeText", () => {
  it("writes a theme so that people can read it too", () => {
    expect(themeText(lantern)).toBe(`{
  "tributaryTheme": 1,
  "name": "Paper Lantern",
  "startedFrom": "tributary-light",
  "main": {
    "background": "#fbf3e4",
    "accent": "#a84a24"
  },
  "colours": {
    "bg-panel": "#f4ead8",
    "lane-1": "#3f7f3a"
  }
}
`);
  });

  it("is read back as the same theme", () => {
    expect(readTheme(themeText(lantern))).toEqual(read);
  });

  it("keeps every colour there is, from every theme", () => {
    for (const { id: start } of BUILT_IN) {
      const all: OwnTheme = {
        ...read,
        start,
        main: Object.fromEntries(MAIN_COLOURS.map(({ id }, index) => [id, `#0000${(index + 16).toString(16)}`])),
        set: Object.fromEntries(ROLES.map((role, index) => [role, `#00${(index + 4096).toString(16)}`])),
      };
      expect(readTheme(themeText(all))).toEqual(all);
    }
  });
});

describe("readTheme", () => {
  const text = themeText(lantern);

  it("finds the theme in a message or a code block", () => {
    expect(readTheme(`Here's mine, have fun!\n\n\`\`\`json\n${text}\`\`\`\nIt's best at night.`)).toEqual(read);
    expect(readTheme(`\uFEFF${text.replace(/\n/g, "\r\n")}`)).toEqual(read);
  });

  it("reads one whose quotes a chat has curled", () => {
    expect(readTheme(text.replace(/"([^"]*)"/g, "“$1”"))).toEqual(read);
  });

  it("says when it isn't a theme", () => {
    for (const other of ["", "hello", "{", "}{", "[1]", "{ }", '{ "name": "tributary", "version": "1.0.0" }', '{ "tributaryTheme": "1", "startedFrom": "tributary-dark" }', '{ "tributaryTheme": 1 }', text.slice(0, -20)]) expect(readTheme(other), other).toBe("notATheme");
  });

  it("says when a newer Tributary made it", () => {
    expect(readTheme(text.replace('"tributaryTheme": 1', '"tributaryTheme": 2'))).toBe("newer");
    expect(readTheme(text.replace("tributary-light", "solarized-light"))).toBe("newer");
  });

  it("leaves out what isn't a colour of the app's", () => {
    const odd = { tributaryTheme: 1, name: 7, startedFrom: "tributary-dark", main: { accent: "red; }", text: "#FFF", shadow: "#000000" }, colours: { bg: "url(https://example.com)", "bg-panel": "#101010", __proto__: "#111111", "no-such": "#222222" } };
    expect(readTheme(JSON.stringify(odd))).toEqual({ id: SHARED_ID, name: "", start: "tributary-dark", main: { text: "#ffffff" }, set: { "--bg-panel": "#101010" }, aside: [] });
    expect(readTheme('{ "tributaryTheme": 1, "startedFrom": "tributary-dark", "main": null, "colours": [] }')).toEqual({ id: SHARED_ID, name: "", start: "tributary-dark", main: {}, set: {}, aside: [] });
  });

  it("trims a name, and shortens one that's too long", () => {
    const named = (name: string) => (readTheme(themeText({ ...lantern, name })) as OwnTheme).name;
    expect(named("  Harbour ")).toBe("Harbour");
    expect(named("x".repeat(200))).toBe("x".repeat(40));
  });
});

describe("a theme's file", () => {
  it("is named after the theme, without what a file's name can't have", () => {
    expect(themeFileName("My Mocha")).toBe("My Mocha.tributary-theme");
    expect(themeFileName("Día y noche ☾")).toBe("Día y noche ☾.tributary-theme");
    expect(themeFileName("Black/White: v2?")).toBe("Black-White- v2-.tributary-theme");
    expect(themeFileName("../../etc")).toBe("-..-etc.tributary-theme");
    expect(themeFileName(" . ")).toBe("Theme.tributary-theme");
    expect(themeFileName("")).toBe("Theme.tributary-theme");
    expect(themeFileName("CON")).toBe("CON theme.tributary-theme");
  });

  it("is known by its ending, in any case", () => {
    expect(["/a/My Mocha.tributary-theme", "C:\\A.TRIBUTARY-THEME"].every(isThemeFile)).toBe(true);
    expect(["/a/tributary-theme", "/a/theme.json", "/a/x.tributary-theme/notes"].some(isThemeFile)).toBe(false);
    expect(withoutEnding("My Mocha.tributary-theme")).toBe("My Mocha");
    expect(withoutEnding("v1.2 night.txt")).toBe("v1.2 night");
  });
});
