// A repository on a stand-in for GitHub (stand-in-gh.mjs), for the tests of the scripts that
// publish betas and releases. Jobs of the Build workflow are run as build.yml has them: their steps' own
// scripts, in order, in a folder with the repository's scripts and the artifacts they download.
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const scripts = dirname(fileURLToPath(import.meta.url));
const { jobs } = parse(readFileSync(join(scripts, "..", "workflows", "build.yml"), "utf8"));

/** What each system's build uploads, by artifact, for a version. */
const BUILT = {
  "tributary-universal-apple-darwin": (v) => [`dmg/Tributary_${v}_universal.dmg`, "macos/Tributary.app.tar.gz", "macos/Tributary.app.tar.gz.sig"],
  "tributary-x86_64-unknown-linux-gnu": (v) => [`appimage/Tributary_${v}_amd64.AppImage`, `appimage/Tributary_${v}_amd64.AppImage.sig`, `rpm/Tributary-${v}-1.x86_64.rpm`],
  "tributary-aarch64-unknown-linux-gnu": (v) => [`appimage/Tributary_${v}_aarch64.AppImage`, `appimage/Tributary_${v}_aarch64.AppImage.sig`, `rpm/Tributary-${v}-1.aarch64.rpm`],
  "tributary-x86_64-pc-windows-msvc": (v) => [`Tributary_${v}_x64-setup.exe`, `Tributary_${v}_x64-setup.exe.sig`],
  "tributary-aarch64-pc-windows-msvc": (v) => [`Tributary_${v}_arm64-setup.exe`, `Tributary_${v}_arm64-setup.exe.sig`],
  "tributary-portable-x64-windows-msvc": (v) => [`Tributary_${v}_x64-portable.zip`],
  "tributary-portable-arm64-windows-msvc": (v) => [`Tributary_${v}_arm64-portable.zip`],
};
const matches = (name, pattern) => new RegExp(`^${pattern.replace(/\*/g, ".*")}$`).test(name);

/** An empty repository, or a copy of another one (`from`). */
export function gitHub(from) {
  const folder = mkdtempSync(join(tmpdir(), "betas-"));
  const state = join(folder, "state");
  mkdirSync(state);
  if (from) cpSync(from.state, state, { recursive: true });
  mkdirSync(join(folder, "bin"));
  writeFileSync(join(folder, "bin", "gh"), `#!/usr/bin/env bash\nexec "${process.execPath}" "${join(scripts, "stand-in-gh.mjs")}" "$@"\n`);
  // curl too: a release's files, as they'd download (all of one, whatever part is asked for).
  writeFileSync(join(folder, "bin", "curl"), `#!/usr/bin/env bash\nwhile [ $# -gt 1 ]; do\n  if [ "$1" = -o ]; then to=$2; fi\n  shift\ndone\ncat "$STATE/files/\${1#*/releases/download/}" > "$to" 2>/dev/null || exit 22\n`);
  for (const name of ["gh", "curl"]) chmodSync(join(folder, "bin", name), 0o755);

  const read = (name) => (existsSync(join(state, name)) ? readFileSync(join(state, name), "utf8") : undefined);
  const json = (name) => (read(name) === undefined ? undefined : JSON.parse(read(name)));
  const write = (name, value) => writeFileSync(join(state, name), JSON.stringify(value));

  /** Runs a script as a step does; what it printed, and whether it passed. */
  function bash(script, { cwd, env = {} }) {
    const run = spawnSync("bash", ["-e", "-c", script], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, PATH: `${join(folder, "bin")}:${process.env.PATH}`, STATE: state, GITHUB_REPOSITORY: "o/r", GITHUB_SHA: "a-commit", GH_TOKEN: "x", WAITS: "0 0", ...env },
    });
    return { passed: run.status === 0, output: run.stdout + run.stderr };
  }
  /** A checkout of the repository's scripts, for one job. */
  function checkout() {
    const cwd = mkdtempSync(join(folder, "job-"));
    cpSync(scripts, join(cwd, ".github", "scripts"), { recursive: true });
    return cwd;
  }

  return {
    state,
    json,
    read,
    write,
    remove: () => rmSync(folder, { recursive: true, force: true }),
    /** A script of the repository's, by itself. */
    script: (command, options = {}) => bash(command, { cwd: options.cwd ?? checkout(), env: options.env }),
    /**
     * The job `id` of a build that made `version`. `build` tells one build's files, and their
     * signatures, from another's of the same version; `files` are the repository's own.
     */
    job(id, version, build = "first", files = {}) {
      const cwd = checkout();
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(cwd, name)), { recursive: true });
        writeFileSync(join(cwd, name), text);
      }
      let output = "";
      for (const step of jobs[id].steps) {
        if (step.uses?.startsWith("actions/download-artifact")) {
          for (const [name, files] of Object.entries(BUILT)) {
            if (step.with.name ? step.with.name !== name : !matches(name, step.with.pattern)) continue;
            for (const file of files(version)) {
              const path = join(cwd, step.with.path, file);
              mkdirSync(dirname(path), { recursive: true });
              writeFileSync(path, `${file.replace(/.*\//, "")} of the ${build} build of ${version}`);
            }
          }
        }
        if (!step.run) continue;
        const run = bash(step.run, { cwd, env: { TAG: `v${version}` } });
        output += run.output;
        if (!run.passed) return { passed: false, step: step.name, output };
      }
      return { passed: true, output };
    },
    /** Betas that came out for Windows and Linux only, without the time it takes to make them. */
    addBetas(versions) {
      const releases = json("releases.json");
      for (const version of versions) {
        const id = releases.at(-1).id + 1;
        releases.push({ id, tag_name: `v${version}`, draft: false, prerelease: true, created_at: new Date(Date.UTC(2026, 11, 1, 0, id)).toISOString(), body: "", assets: [] });
      }
      write("releases.json", releases);
    },
    release: (version) => json("releases.json")?.find((release) => release.tag_name === `v${version}`),
    channel: (name) => json(`updates/beta/${name}.json`),
    /**
     * What a copy of Tributary on `system` (like darwin-aarch64) is offered by the first of
     * its channels that's there, as the updater reads it: a version with nothing for the
     * system is an error, and so is a file that isn't there or isn't the one that was signed.
     */
    offered(system, channels) {
      const manifest = channels.map((name) => json(`updates/beta/${name}.json`)).find(Boolean);
      if (!manifest) return undefined;
      const file = manifest.platforms[system];
      if (!file) throw new Error(`${system} has nothing in ${manifest.version}`);
      const [, tag, name] = file.url.match(/\/releases\/download\/([^/]+)\/([^/]+)$/).map(decodeURIComponent);
      const [published, signature] = [read(`files/${tag}/${name}`), read(`files/${tag}/${name}.sig`)];
      if (!published) throw new Error(`${name} of ${tag} doesn't download`);
      if (file.signature !== signature || signature !== published.replace(name, `${name}.sig`)) throw new Error(`${name} of ${tag} isn't what was signed`);
      return manifest.version;
    },
  };
}
