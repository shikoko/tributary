// Builds demo repositories to try Tributary on, with made-up people:
//
//   notebook   a small app: feature branches, merges, tags, a stash, uncommitted work,
//              and a local "origin" that a teammate has pushed to since the last fetch
//   studio     a game: lockable assets (Git LFS locking, served by lfs-locks.mjs), big
//              files that aren't in LFS, a commit lost to a reset, and a branch per
//              pull request
//   assets     a remote whose files are stored with Git LFS, to clone (with Git LFS installed)
//
//   node tools/preview/demo.mjs [folder]           build them (default: in the system's temp)
//   node tools/preview/demo.mjs --serve [folder]   and run the preview on them (npm run preview:demo)
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_ENV, PEOPLE } from "./demo/common.mjs";
import { buildNotebook } from "./demo/notebook.mjs";
import { buildAssets, buildStudio } from "./demo/studio.mjs";

// The demos' parts are in demo/; what other tools use from them is here too.
export { DEMO_ENV, DEMO_IDENTITY } from "./demo/common.mjs";
export { buildNotebook } from "./demo/notebook.mjs";
export { buildAssets, buildStudio } from "./demo/studio.mjs";
export { demoFork, demoForks, demoForksElsewhere, STUDIO_FORK_REQUEST, STUDIO_FORK_REQUEST_DETAILS, STUDIO_PULL_REQUEST_CONVERSATIONS, STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS, studioCommitRuns } from "./demo/hosting.mjs";

/**
 * A stand-in for your global git config while the preview works on the demos: Maya Chen
 * as the usual identity, and Git LFS set up, so screenshots show neither your name nor
 * this computer's settings.
 */
function writeDemoGlobalConfig(root) {
  const file = join(root, "demo-global.gitconfig");
  writeFileSync(
    file,
    [
      "[user]",
      `\tname = ${PEOPLE.maya[0]}`,
      `\temail = ${PEOPLE.maya[1]}`,
      '[filter "lfs"]',
      "\tclean = git-lfs clean -- %f",
      "\tsmudge = git-lfs smudge -- %f",
      "\tprocess = git-lfs filter-process",
      "\trequired = true",
      "",
    ].join("\n"),
  );
  return file;
}

export function demoEnv(demos) {
  return { ...DEMO_ENV, GIT_CONFIG_GLOBAL: demos.globalConfig, TRIBUTARY_SSH_DIR: demos.sshDir };
}

/**
 * A folder of SSH keys for the preview, in place of ~/.ssh: one public key, Maya's (a key
 * no one has the private half of), so Settings → SSH keys has something to show.
 */
function writeDemoSshKeys(root) {
  const dir = join(root, "ssh");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "id_ed25519.pub"), "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGxQ4oTTN0iSGKNPhlrkKZHzrqLmVp7HmVi2cQ6HTFxa maya@studio-laptop\n");
  return dir;
}

/** Build every demo repository in `root`. Resolves to their folders. */
export function buildDemos(root = join(tmpdir(), "tributary-demo"), options = {}) {
  mkdirSync(root, { recursive: true });
  const configFile = join(root, "empty.gitconfig");
  writeFileSync(configFile, "");
  return {
    root,
    globalConfig: writeDemoGlobalConfig(root),
    sshDir: writeDemoSshKeys(root),
    notebook: buildNotebook(root, configFile),
    studio: buildStudio(root, configFile, options),
    assets: buildAssets(root, configFile),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const serve = process.argv.includes("--serve");
  const folder = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  if (serve) {
    // Build the demos, and run the lock server and the preview for them.
    const { startLockServer } = await import("./lfs-locks.mjs");
    const { startPreview } = await import("./server.mjs");
    const locks = await startLockServer();
    const demos = buildDemos(folder ? resolve(folder) : undefined, { lockServer: locks.url });
    console.log(`Demo repositories (paste one into "Open repository"):\n  ${demos.notebook}\n  ${demos.studio}`);
    if (demos.assets) console.log(`A remote with Git LFS files, to clone:\n  ${demos.assets}`);
    await startPreview({ env: demoEnv(demos) });
  } else {
    const demos = buildDemos(folder ? resolve(folder) : undefined);
    console.log(`Demo repositories:\n  ${demos.notebook}\n  ${demos.studio}`);
    if (demos.assets) console.log(`A remote with Git LFS files, to clone:\n  ${demos.assets}`);
    console.log("The studio's locks come from `node tools/preview/lfs-locks.mjs`.");
  }
}
