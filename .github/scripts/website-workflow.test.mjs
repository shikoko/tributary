// How the Website workflow (.github/workflows/website.yml) asks GitHub's API: only through
// scripts that ask again after a temporary error. And that Build makes no beta for a change to
// only those scripts (but one for github-api.mjs, which the version is worked out with too).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const { jobs } = parse(read("../workflows/website.yml"));
const { steps } = jobs.pack;
const step = (name) => steps.findIndex((other) => other.name === name || other.uses?.startsWith(`${name}@`));
const scripts = [...read("../workflows/website.yml").matchAll(/run: node \.github\/scripts\/([\w-]+)\.mjs/g)].map((found) => found[1]);

describe("Pack", () => {
  it("asks GitHub's API only through scripts that ask again", () => {
    expect(scripts).toEqual(["pages-on", "badges"]);
    for (const name of scripts) {
      const script = read(`${name}.mjs`);
      expect(script, name).toContain('import { getFromGitHub } from "./github-api.mjs";');
      expect(script, name).not.toMatch(/\bfetch\(/);
    }
    for (const { run = "" } of steps) expect(run).not.toMatch(/\bgh api\b|\bcurl\b/);
  });

  it("has the scripts before it runs them, and checks Pages is on before anything else", () => {
    expect(step("actions/checkout")).toBe(0);
    expect(step("Is Pages switched on?")).toBe(1);
    for (const later of steps.slice(2)) expect(later.if, later.name ?? later.uses).toBe("steps.pages.outputs.on == 'true'");
  });
});

describe("Build", () => {
  const pattern = read("../workflows/build.yml").match(/grep -qvE '([^']+)' <<<"\$changed"/)[1];
  /** Whether Build would make a beta for a merge that changed only `file`. */
  const makesBeta = (file) => {
    try {
      execFileSync("grep", ["-qvE", pattern], { input: `${file}\n` });
      return true;
    } catch {
      return false;
    }
  };

  // Not on Windows, where there may be no grep.
  it.skipIf(process.platform === "win32")("makes no beta for the website, its workflow or its scripts", () => {
    const own = [...scripts, "website-workflow"].flatMap((name) => [`${name}.mjs`, `${name}.test.mjs`]);
    const files = own.filter((name) => existsSync(new URL(name, import.meta.url))).map((name) => `.github/scripts/${name}`);
    expect(files).toHaveLength(5);
    for (const file of [...files, "site/index.html", ".github/workflows/website.yml"]) expect(makesBeta(file), file).toBe(false);
    for (const file of [".github/scripts/next-version.mjs", ".github/scripts/github-api.mjs", ".github/workflows/build.yml", "src/App.tsx"]) expect(makesBeta(file), file).toBe(true);
  });
});
