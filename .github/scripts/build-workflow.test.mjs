// How the Build workflow (.github/workflows/build.yml) makes and signs the Windows files: in
// layers, each in jobs of its own, signed for both processors at once, apart from the macOS
// and Linux builds. And what a beta and a release wait for. Most of it only runs in full on a
// release, so it's checked here.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const { jobs, concurrency } = parse(read("../workflows/build.yml"));
const action = parse(read("../actions/signpath/action.yml"));
const buildApp = parse(read("../actions/build-app/action.yml"));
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
    expect(windowsJobs.filter((id) => id !== "windows-portable")).toEqual(["windows", "windows-sign-program", "windows-installers", "windows-sign-installers", "windows-setup", "windows-sign-setup"]);
    expect(needs("windows-sign-program")).toContain("windows");
    expect(needs("windows-installers")).toContain("windows-sign-program");
    expect(needs("windows-sign-installers")).toContain("windows-installers");
    expect(needs("windows-setup")).toContain("windows-sign-installers");
    expect(needs("windows-sign-setup")).toContain("windows-setup");
  });

  it("don't wait for the macOS or Linux builds, so re-running those signs nothing again", () => {
    for (const id of windowsJobs) {
      for (const other of ["mac", "linux"]) expect([...upstream(id)], id).not.toContain(other);
    }
  });

  it("are the only ones that build for Windows", () => {
    expect(jobs.mac.name).toBe("macOS");
    expect(jobs.linux.strategy.matrix.include.map((entry) => entry.name)).toEqual(["Linux", "Linux ARM"]);
    for (const id of ["windows", "windows-portable", "windows-installers", "windows-setup"]) {
      expect(jobs[id].strategy.matrix.include.map(({ name, os, arch }) => [name, os, arch]), id).toEqual([
        ["Windows", "windows-latest", "x64"],
        ["Windows ARM", "windows-11-arm", "arm64"],
      ]);
    }
  });
});

describe("the macOS and Linux jobs", () => {
  it("build the app with the same steps, each for its own targets", () => {
    const given = Object.keys(buildApp.inputs);
    const required = given.filter((name) => buildApp.inputs[name].required);
    for (const id of ["mac", "linux"]) {
      const { with: inputs } = steps(id).find((step) => step.uses === "./.github/actions/build-app");
      expect(given, id).toEqual(expect.arrayContaining(Object.keys(inputs)));
      expect(Object.keys(inputs), id).toEqual(expect.arrayContaining(required));
      expect(inputs["signing-key"], id).toBe("${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}");
      expect(jobs[id].environment, id).toContain("'release' || 'test-build'");
    }
  });
});

const WINDOWS_AND_LINUX = [
  "tributary-aarch64-pc-windows-msvc",
  "tributary-aarch64-unknown-linux-gnu",
  "tributary-portable-arm64-windows-msvc",
  "tributary-portable-x64-windows-msvc",
  "tributary-x86_64-pc-windows-msvc",
  "tributary-x86_64-unknown-linux-gnu",
];
const MAC = "tributary-universal-apple-darwin";

describe("what's published", () => {
  /** The installers a job publishes: those it downloads that a job it waits for uploads. */
  const published = (id) => {
    const built = [...upstream(id)].flatMap(uploads);
    return downloads(id)
      .flatMap(({ name, pattern }) => built.filter((other) => (name ? other === name : glob(pattern).test(other))))
      .sort();
  };

  it("is every system's, in a release", () => {
    expect(needs("release")).toEqual(expect.arrayContaining(["mac", "linux", "windows-sign-setup"]));
    expect(published("release")).toEqual([...WINDOWS_AND_LINUX, MAC].sort());
  });

  it("is Windows' and Linux's in a beta, which doesn't wait for the Mac", () => {
    expect([...upstream("beta")]).toEqual(expect.arrayContaining(["linux", "windows-sign-setup"]));
    expect([...upstream("beta")]).not.toContain("mac");
    expect(published("beta")).toEqual(WINDOWS_AND_LINUX);
    // It leaves the Mac's out by name too, as they may be there already.
    for (const { pattern } of downloads("beta")) expect(glob(pattern).test(MAC), pattern).toBe(false);
  });

  it("is then the Mac's, added to the beta once it's out", () => {
    expect(needs("beta-mac")).toEqual(expect.arrayContaining(["mac", "beta"]));
    expect(published("beta-mac")).toEqual([MAC]);
  });

  it("only ever comes from develop, for a beta, and main, for a release", () => {
    for (const id of ["beta", "beta-mac"]) expect(jobs[id].if, id).toBe("github.ref == 'refs/heads/develop'");
    expect(jobs.release.if).toBe("github.ref == 'refs/heads/main'");
  });

  it("isn't held back by the Mac in what only needs Linux's files", () => {
    for (const id of ["flatpak", "flatpak-check", "fedora"]) expect([...upstream(id)], id).not.toContain("mac");
  });
});

describe("a newer merge into develop", () => {
  it("has a run of its own, which cancels none before it", () => {
    expect(concurrency.group).toBe("${{ github.workflow }}-${{ github.ref }}${{ github.ref == 'refs/heads/develop' && format('-{0}', github.run_id) || '' }}");
  });

  it("replaces the Linux and Windows builds before it, but never a Mac build", () => {
    for (const id of ["linux", "windows"]) {
      expect(jobs[id].concurrency["cancel-in-progress"], id).toBe("${{ github.ref != 'refs/heads/main' }}");
      // One group for each system, so none replaces another of the same build.
      expect(expand(jobs[id], jobs[id].concurrency.group), id).toHaveLength(2);
    }
    expect(jobs.mac.concurrency["cancel-in-progress"]).toBe(false);
  });

  it("has no place among the builds when it isn't built", () => {
    for (const id of ["mac", "linux", "windows"]) {
      expect(jobs[id].if, id).toBe("needs.version.outputs.build == 'true'");
      expect(jobs[id].concurrency.group, id).toContain("-${{ needs.version.outputs.build }}");
    }
  });

  it("leaves alone the jobs that publish what's built", () => {
    for (const id of ["windows-sign-setup", "beta", "beta-mac", "release", "copr"]) expect(jobs[id].concurrency, id).toBeUndefined();
  });
});

describe("the beta channels", () => {
  const app = read("../../src-tauri/src/updates.rs");
  const channel = (constant) => app.match(new RegExp(`const ${constant}: &str =\\s*"[^"]*/updates/([^"]+)"`))[1];
  const commands = (id) => steps(id).map((step) => step.run ?? "").join("\n");

  it("are the ones the app reads, each pointed once its systems have their files", () => {
    expect(commands("beta")).toContain(`offer-beta.sh "$TAG" ${channel("BETA_WINDOWS_LINUX")}\n`);
    expect(commands("beta")).not.toContain(`offer-beta.sh "$TAG" ${channel("BETA")}`);
    expect(commands("beta-mac")).toContain(`offer-beta.sh "$TAG" ${channel("BETA")}`);
  });

  it("are both pointed at a release", () => {
    expect(commands("release")).toContain(`beta-channel.sh latest.json ${channel("BETA_WINDOWS_LINUX")} ${channel("BETA")}`);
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

describe("the portable version for Windows", () => {
  const job = jobs["windows-portable"];
  const step = (name) => steps("windows-portable").find((step) => step.name === name);

  it("is the program as it's signed, without a signing request of its own", () => {
    expect(needs("windows-portable")).toContain("windows-sign-program");
    expect(downloads("windows-portable")).toContainEqual({ name: "windows-program-signed", path: "windows/program" });
    expect(step("Make the .zip").run).toContain("windows/program/${{ matrix.arch }}/tributary.exe $env:ZIP");
    expect(signingJobs).not.toContain("windows-portable");
    expect(artifactConfiguration).not.toContain("portable");
  });

  it("comes with the licences of what it's made with, as they were when it was built", () => {
    expect(downloads("windows-portable").map(({ name }) => name)).toEqual(expect.arrayContaining(["windows-notices-x64", "windows-notices-arm64"]));
    expect(read("portable-zip.ps1")).toContain("$Program, LICENSE, THIRD_PARTY_NOTICES.txt");
  });

  it("is named like the setup, which is how Tributary finds the newer one", () => {
    const name = (text) => text.replaceAll("${{ needs.version.outputs.version }}", "V").replaceAll("${VERSION}", "V");
    const setup = steps("windows-setup").find((step) => step.name === "Build the setup").run.match(/windows\/setup\/([^"]+-setup\.exe)/)[1];
    const portable = read("../../src-tauri/src/updates/portable.rs");
    const [, from] = portable.match(/strip_suffix\("([^"]+)"\)/);
    const [, to] = portable.match(/format!\("\{start\}([^"]+)"\)/);
    expect(name(setup).endsWith(from)).toBe(true);
    expect(name(job.env.ZIP)).toBe(`windows/portable/${name(setup).replace(from, to)}`);
  });

  it("is started, unpacked, before it's kept", () => {
    const names = steps("windows-portable").map((step) => step.name ?? step.uses);
    expect(names.indexOf("Make the .zip")).toBeLessThan(names.indexOf("Unpacked, it starts"));
    expect(names.indexOf("Unpacked, it starts")).toBeLessThan(names.indexOf("actions/upload-artifact@v7"));
    expect(step("Unpacked, it starts").run).toBe(".github/scripts/portable-starts.ps1 $env:ZIP");
    // By its own window's title: Tributary has an invisible one too, there before it.
    const [{ title }] = JSON.parse(read("../../src-tauri/tauri.conf.json")).app.windows;
    expect(read("portable-starts.ps1")).toContain(`Test-Window $tributary.Id "${title}"`);
  });

  it("comes with the data folder Tributary looks for, and is started with it and without", () => {
    const [, name] = read("../../src-tauri/src/data_folder.rs").match(/const NAME: &str = "([^"]+)"/);
    const { identifier } = JSON.parse(read("../../src-tauri/tauri.conf.json"));
    const script = read("portable-starts.ps1");
    expect(script).toContain(`Remove-Item -Recurse "$folder\\${name}"`);
    expect(script).toContain(`"$env:APPDATA\\${identifier}", "$env:LOCALAPPDATA\\${identifier}"`);
    expect(read("../../docs/features.md")).toContain(`in the \`${name}\` folder beside \`tributary.exe\``);
    // Unpacked over an older version's, it replaces nothing but what says what it's for.
    const folder = `src-tauri/windows/portable/${name}`;
    expect(read("portable-zip.ps1")).toContain(`THIRD_PARTY_NOTICES.txt, ${folder} -DestinationPath`);
    expect(readdirSync(new URL(`../../${folder}`, import.meta.url))).toEqual(["README.txt"]);
  });

  it("is told from an installed copy by the uninstaller, which the installers' own check looks for", () => {
    const [, uninstaller] = read("../../src-tauri/src/updates/portable.rs").match(/const UNINSTALLER: &str = "([^"]+)"/);
    const check = steps("windows-installers").find((step) => step.name === "What it installs has its uninstaller beside it").run;
    expect(check).toContain(`test -f "$RUNNER_TEMP/installed/${uninstaller}"`);
    // And nothing puts it in the .zip.
    expect(read("portable-zip.ps1")).not.toContain(uninstaller);
  });

  it("is in every beta and release, which wait for it", () => {
    for (const id of ["beta", "release"]) expect(needs(id), id).toContain("windows-portable");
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
