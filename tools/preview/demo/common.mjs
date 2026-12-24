// What every demo repository is made with: the made-up people, git's environment, and making a repository and its remote.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * The git identity for the preview's own commits and stashes in the demo repositories,
 * so that your name doesn't end up in screenshots (git takes these over the repository's
 * settings).
 */
export const DEMO_IDENTITY = {
  GIT_AUTHOR_NAME: "Maya Chen",
  GIT_AUTHOR_EMAIL: "maya@example.com",
  GIT_COMMITTER_NAME: "Maya Chen",
  GIT_COMMITTER_EMAIL: "maya@example.com",
};

/**
 * What the preview runs git with on the demo repositories: Maya Chen's identity, and
 * permission to clone the notebook's submodule from a folder on this computer (git only
 * allows that when asked to, since 2.38).
 */
export const DEMO_ENV = {
  ...DEMO_IDENTITY,
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "protocol.file.allow",
  GIT_CONFIG_VALUE_0: "always",
};

export const PEOPLE = {
  maya: ["Maya Chen", "maya@example.com"],
  sam: ["Sam Okafor", "sam@example.com"],
  lena: ["Lena Fischer", "lena@example.com"],
  diego: ["Diego Ramos", "diego@example.com"],
  priya: ["Priya Nair", "priya@example.com"],
  rosa: ["Rosa Bell", "rosa@example.com"],
  theo: ["Theo Park", "theo@example.com"],
};

/** Runs git in one repository, as one person at a time, on a clock that moves forward. */
export function repository(folder, { configFile, start }) {
  let clock = start;
  const run = (args, { who = "maya", hours = 0 } = {}) => {
    clock += Math.round(hours * 3600);
    const [name, email] = PEOPLE[who];
    const date = `@${clock} +0100`;
    return execFileSync("git", args, {
      cwd: folder,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        // Nothing from your own git setup (signing, hooks, templates) gets in.
        GIT_CONFIG_GLOBAL: configFile,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: name,
        GIT_AUTHOR_EMAIL: email,
        GIT_COMMITTER_NAME: name,
        GIT_COMMITTER_EMAIL: email,
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      },
    }).trim();
  };
  const write = (path, text, { append = true } = {}) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    (append ? appendFileSync : writeFileSync)(join(folder, path), text);
  };
  const binary = (path, bytes) => write(path, randomBytes(bytes), { append: false });
  const commit = (message, who, hours, ...paths) => {
    for (const path of paths) write(path, `${message}\n`);
    run(["add", "-A"]);
    run(["commit", "-q", "-m", message], { who, hours });
  };
  return { folder, run, write, binary, commit };
}

export const days = (n) => n * 86400;
export const now = () => Math.floor(Date.now() / 1000);

/**
 * What git runs with outside `repository`: none of your own git setup either. (Git for
 * Windows' own settings turn on core.autocrlf, say: a clone made with it has CRLF line
 * endings that `repository`'s git, without it, then takes for changes.)
 */
export function gitEnv(configFile) {
  return { ...process.env, GIT_CONFIG_GLOBAL: configFile, GIT_CONFIG_NOSYSTEM: "1" };
}

export function setUp(folder, configFile) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  execFileSync("git", ["init", "-q", "--initial-branch=main", folder], { env: gitEnv(configFile) });
  execFileSync("git", ["-C", folder, "config", "user.name", PEOPLE.maya[0]]);
  execFileSync("git", ["-C", folder, "config", "user.email", PEOPLE.maya[1]]);
  execFileSync("git", ["-C", folder, "config", "commit.gpgsign", "false"]);
}

/** A bare repository to push to, and a teammate's clone of it. */
export function remote(root, name, configFile) {
  const bare = join(root, "remotes", `${name}.git`);
  rmSync(bare, { recursive: true, force: true });
  mkdirSync(dirname(bare), { recursive: true });
  execFileSync("git", ["init", "-q", "--bare", "--initial-branch=main", bare], { env: gitEnv(configFile) });
  return bare;
}

/** Whether Git LFS is installed. */
export function hasGitLfs() {
  try {
    execFileSync("git", ["lfs", "version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
