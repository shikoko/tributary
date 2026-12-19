// How the Build workflow (.github/workflows/build.yml) makes and signs the Windows files: in
// layers, each in jobs of its own, signed for both processors at once, apart from the macOS
// and Linux builds. Most of it only runs in full on a release, so it's checked here.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const { jobs } = parse(read("../workflows/build.yml"));
const action = parse(read("../actions/signpath/action.yml"));
const artifactConfiguration = read("../signpath/artifact-configuration.xml");

const needs = (id) => [jobs[id].needs ?? []].flat();
/** Every job `id` waits for, directly or through others. */
function upstream(id) {
  const seen = new Set();
  const visit = (job) => {
    for (const other of needs(job)) {
      if (!seen.has(other)) {
        seen.add(other);
        visit(other);
      }
    }
  };
  visit(id);
  return seen;
}

/** `text` for each of the job's matrix entries, with ${{ matrix.… }} filled in. */
function expand(job, text) {
  const entries = job.strategy?.matrix?.include ?? [{}];
  return [...new Set(entries.map((entry) => text.replace(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g, (_, key) => entry[key] ?? `<${key}>`)))];
}

const steps = (id) => jobs[id].steps ?? [];
const uses = (step, name) => (step.uses ?? "").startsWith(name);
/** The artifacts a job uploads, by name. */
const uploads = (id) => steps(id).filter((step) => uses(step, "actions/upload-artifact")).flatMap((step) => expand(jobs[id], step.with.name));
/** The artifacts a job downloads by name (with where to), and by pattern. */
const downloads = (id) =>
  steps(id)
    .filter((step) => uses(step, "actions/download-artifact"))
    .flatMap((step) => (step.with.name ? expand(jobs[id], step.with.name).map((name) => ({ name, path: step.with.path ?? "." })) : [{ pattern: step.with.pattern }]));
const glob = (pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

const windowsJobs = Object.keys(jobs).filter((id) => id === "windows" || id.startsWith("windows-"));
const signingJobs = Object.keys(jobs).filter((id) => steps(id).some((step) => step.uses === "./.github/actions/signpath"));

describe("the Windows jobs", () => {
  it("are the program, the installers and the setup, each signed before the next", () => {
    expect(windowsJobs).toEqual(["windows", "windows-sign-program", "windows-installers", "windows-sign-installers", "windows-setup", "windows-sign-setup"]);
    expect(needs("windows-sign-program")).toContain("windows");
    expect(needs("windows-installers")).toContain("windows-sign-program");
    expect(needs("windows-sign-installers")).toContain("windows-installers");
    expect(needs("windows-setup")).toContain("windows-sign-installers");
    expect(needs("windows-sign-setup")).toContain("windows-setup");
  });

  it("don't wait for the macOS or Linux builds, so re-running those signs nothing again", () => {
    for (const id of windowsJobs) expect([...upstream(id)], id).not.toContain("build");
  });

  it("are the only ones that build for Windows", () => {
    expect(jobs.build.strategy.matrix.include.map((entry) => entry.name)).toEqual(["macOS", "Linux", "Linux ARM"]);
    for (const id of ["windows", "windows-installers", "windows-setup"]) {
      expect(jobs[id].strategy.matrix.include.map(({ name, os, arch }) => [name, os, arch]), id).toEqual([
        ["Windows", "windows-latest", "x64"],
        ["Windows ARM", "windows-11-arm", "arm64"],
      ]);
    }
  });

  it("make what the beta and the release publish, before they're published", () => {
    for (const id of ["beta", "release"]) {
      expect([...upstream(id)], id).toEqual(expect.arrayContaining(["build", "windows-sign-setup"]));
      const pattern = glob(downloads(id).find((download) => download.pattern).pattern);
      const published = [...upstream(id)].flatMap(uploads).filter((name) => pattern.test(name));
      expect(published.sort(), id).toEqual([
        "tributary-aarch64-pc-windows-msvc",
        "tributary-aarch64-unknown-linux-gnu",
        "tributary-universal-apple-darwin",
        "tributary-x86_64-pc-windows-msvc",
        "tributary-x86_64-unknown-linux-gnu",
      ]);
    }
  });
});

describe("every job", () => {
  it("downloads by name only what a job it waits for uploads", () => {
    for (const id of Object.keys(jobs)) {
      const before = new Set([...upstream(id)].flatMap(uploads));
      for (const download of downloads(id).filter((download) => download.name)) {
        expect(before.has(download.name), `${id} downloads ${download.name}`).toBe(true);
      }
    }
  });
});

describe("signing", () => {
  it("is a job for each layer", () => {
    expect(signingJobs).toEqual(["windows-sign-program", "windows-sign-installers", "windows-sign-setup"]);
  });

  it("sends both processors' files in one signing request, in a folder for each", () => {
    for (const id of signingJobs) {
      const { folder } = steps(id).find((step) => step.uses === "./.github/actions/signpath").with;
      const into = Object.fromEntries(downloads(id).map((download) => [download.path, download.name]));
      expect(into[`${folder}/x64`], id).toMatch(/-x64$/);
      expect(into[`${folder}/arm64`], id).toMatch(/-arm64$/);
      expect(Object.keys(into).filter((path) => path.startsWith(`${folder}/`)).sort(), id).toEqual([`${folder}/arm64`, `${folder}/x64`]);
    }
  });

  it("happens only when the build signs, with the policy the Version job chose", () => {
    for (const id of signingJobs) {
      const sign = steps(id).find((step) => step.uses === "./.github/actions/signpath");
      expect(sign.if, id).toBe("needs.version.outputs.signing != ''");
      expect(sign.with.policy, id).toBe("${{ needs.version.outputs.signing }}");
      expect(sign.with.version, id).toBe("${{ needs.version.outputs.version }}");
      expect(needs(id), id).toContain("version");
    }
    expect(jobs.version.outputs.signing).toBe("${{ steps.signing.outputs.policy }}");
  });

  it("runs on Windows, which checks the signatures, only when the build signs", () => {
    for (const id of signingJobs) {
      expect(jobs[id]["runs-on"], id).toBe("${{ needs.version.outputs.signing && 'windows-latest' || 'ubuntu-24.04' }}");
    }
  });

  it("waits for a release's approval nearly as long as a job can run", () => {
    const wait = action.runs.steps.find((step) => uses(step, "signpath/github-action-submit-signing-request")).with["wait-for-completion-timeout-in-seconds"];
    const seconds = Number(wait.match(/'release-signing' && '(\d+)'/)[1]);
    for (const id of signingJobs) {
      const minutes = Number(String(jobs[id]["timeout-minutes"]).match(/'release-signing' && (\d+)/)[1]);
      // A job runs for six hours at most; the rest of it needs a few minutes.
      expect(minutes, id).toBe(360);
      expect(seconds, id).toBeGreaterThan((minutes - 30) * 60);
      expect(seconds, id).toBeLessThan((minutes - 5) * 60);
    }
  });

  it("puts each layer's files where the artifact configuration expects them", () => {
    // The program round: the program and the uninstall window, by those names.
    const gather = steps("windows").find((step) => step.name === "Gather the program").run;
    expect(gather).toContain("release/tributary.exe");
    expect(gather).toContain("tributary-uninstall.exe windows/program/");
    expect(artifactConfiguration).toContain('path="*/tributary.exe"');
    expect(artifactConfiguration).toContain('path="*/tributary-uninstall.exe"');
    // The installers round.
    const installers = steps("windows-installers").find((step) => step.name === "Build the installers").run;
    expect(installers).toContain('"$work/just-me.exe"');
    expect(installers).toContain('"$work/everyone.exe"');
    expect(artifactConfiguration).toContain('path="*/just-me.exe"');
    expect(artifactConfiguration).toContain('path="*/everyone.exe"');
    // The setup round.
    const setup = steps("windows-setup").find((step) => step.name === "Build the setup").run;
    expect(setup).toContain('"windows/setup/Tributary_${VERSION}_${{ matrix.arch }}-setup.exe"');
    expect(artifactConfiguration).toContain('path="*/Tributary_${version}_*-setup.exe"');
  });
});

describe("the update signature", () => {
  it("is made after SignPath's, of the files as they're published", () => {
    const names = steps("windows-sign-setup").map((step) => step.name ?? step.uses);
    expect(names.indexOf("Sign them")).toBeLessThan(names.indexOf("Sign them for updates"));
    expect(names.indexOf("Sign them for updates")).toBeLessThan(names.indexOf("Attest where the setups came from"));
    expect(names.indexOf("Attest where the setups came from")).toBeLessThan(names.indexOf("actions/upload-artifact@v7"));
  });
});
