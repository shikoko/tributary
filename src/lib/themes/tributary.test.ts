import { describe, expect, it } from "vitest";
// @ts-expect-error type error without @types/node package
import { readFileSync } from "node:fs";
import { TRIBUTARY, TRIBUTARY_BLUE_ORANGE } from "./tributary";

const css = (readFileSync(new URL("../../styles/theme.css", import.meta.url), "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "");

/** The roles that are colours in the first rule for `selector`, as theme.css has them. */
function rolesIn(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const rule = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...rule.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]).filter(([, value]) => /^(#|rgba?\(|\d+ \d+ \d+$|var\()/.test(value)));
}

/** With `var(--other)` followed to what it is. */
function resolved(roles: Record<string, string>): Record<string, string> {
  const value = (role: string): string => {
    const other = /^var\((--[\w-]+)\)$/.exec(roles[role] ?? "");
    return other ? value(other[1]) : roles[role];
  };
  return Object.fromEntries(Object.keys(roles).map((role) => [role, value(role)]));
}

/** Those of `roles` that `expected` has otherwise, as "role: this, not that". */
const differences = (roles: Record<string, string>, expected: Record<string, string>) =>
  Object.keys(expected)
    .filter((role) => roles[role]?.toLowerCase() !== expected[role].toLowerCase())
    .map((role) => `${role}: ${roles[role]}, not ${expected[role]}`);

const dark = rolesIn(":root");
const light = { ...dark, ...rolesIn(':root[data-theme="light"]') };

describe("Tributary's own themes", () => {
  it("are read from theme.css", () => {
    expect(Object.keys(dark).length).toBeGreaterThan(100);
  });

  it("have the dark theme's colours in theme.css", () => {
    expect(differences(TRIBUTARY.dark, resolved(dark))).toEqual([]);
  });

  it("have the light theme's colours in theme.css", () => {
    expect(differences(TRIBUTARY.light, resolved(light))).toEqual([]);
  });

  it("have its blue and orange lines", () => {
    expect(differences(TRIBUTARY_BLUE_ORANGE.dark, rolesIn(':root[data-diff-colors="blue-orange"]'))).toEqual([]);
    expect(differences(TRIBUTARY_BLUE_ORANGE.light, { ...rolesIn(':root[data-diff-colors="blue-orange"]'), ...rolesIn(':root[data-theme="light"][data-diff-colors="blue-orange"]') })).toEqual([]);
  });
});
