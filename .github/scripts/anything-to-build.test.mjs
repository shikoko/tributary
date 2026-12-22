// anything-to-build.sh on a small repository with a beta's tag, against a stand-in for GitHub
// that has the beta channel (stand-in-gh.mjs).
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitHub } from "./betas.test-helper.mjs";

const scripts = dirname(fileURLToPath(import.meta.url));

describe.skipIf(process.platform === "win32")("a merge into develop", () => {
  let github;
  let folder;
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=Someone", "-c", "user.email=someone@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: folder, encoding: "utf8" }).trim();
  /** Changes `file` in a commit of its own; the commit. */
  const change = (file) => {
    mkdirSync(join(folder, dirname(file)), { recursive: true });
    writeFileSync(join(folder, file), `${Math.random()}`);
    git("add", "--force", file);
    git("commit", "--quiet", "-m", file);
    return git("rev-parse", "HEAD");
  };
  /** What beta/latest.json offers: the newest version that's there for every system. */
  const everyoneHas = (version) => {
    mkdirSync(join(github.state, "updates", "beta"), { recursive: true });
    writeFileSync(join(github.state, "updates", "beta", "latest.json"), JSON.stringify({ version }));
  };
  /** Whether a merge that brought develop from `before` to its tip makes a beta. */
  const makesBeta = (before) => {
    const output = join(github.state, "output");
    writeFileSync(output, "");
    const run = github.script(`.github/scripts/anything-to-build.sh ${before}`, { cwd: folder, env: { GITHUB_SHA: git("rev-parse", "HEAD"), GITHUB_OUTPUT: output } });
    expect(run.passed, run.output).toBe(true);
    return readFileSync(output, "utf8").trim();
  };

  beforeEach(() => {
    github = gitHub();
    folder = join(github.state, "repository");
    mkdirSync(folder);
    git("init", "--quiet", "--initial-branch=develop");
    writeFileSync(join(folder, ".git", "info", "exclude"), ".github/\n");
    cpSync(scripts, join(folder, ".github", "scripts"), { recursive: true });
    change("src/App.tsx");
    git("tag", "v0.3.0-beta.1");
    everyoneHas("0.3.0-beta.1");
  });
  afterEach(() => github.remove());

  it("makes a beta when it changes the app", () => {
    const before = git("rev-parse", "HEAD");
    change("src/App.tsx");
    expect(makesBeta(before)).toBe("build=true");
  });

  it("makes none when it's only documentation or the website", () => {
    const before = git("rev-parse", "HEAD");
    for (const file of ["README.md", "docs/features.md", "site/index.html", ".github/scripts/badges.mjs"]) change(file);
    expect(makesBeta(before)).toBe("build=false");
  });

  it("makes one for the code merged before it, when Macs haven't got that yet", () => {
    const code = change("src/App.tsx");
    git("tag", "v0.3.0-beta.2");
    change("README.md");
    // Out for Windows and Linux, but this merge cancels its Mac build.
    expect(makesBeta(code)).toBe("build=true");
    everyoneHas("0.3.0-beta.2");
    expect(makesBeta(code)).toBe("build=false");
  });

  it("goes by the merge itself when it can't tell what everyone has", () => {
    const code = change("src/App.tsx");
    change("README.md");
    github.write("errors.json", { "contents/beta/latest.json": 503 });
    expect(makesBeta(code)).toBe("build=false");
    expect(makesBeta("v0.3.0-beta.1")).toBe("build=true");
    // Or its beta's tag isn't there.
    github.write("errors.json", {});
    everyoneHas("0.3.0-beta.9");
    expect(makesBeta(code)).toBe("build=false");
  });
});
