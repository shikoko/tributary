// What the README's screenshots (screenshots.mjs and the files here) share: the folder they're
// written to, the browser and the preview, the demo repositories, and opening a window on them.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDemos, demoEnv } from "../demo.mjs";
import { startLockServer } from "../lfs-locks.mjs";
import { startPreview } from "../server.mjs";

/** tools/preview, where the preview and its demos are. */
const here = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const onlyAt = args.indexOf("--only");
export const only = onlyAt >= 0 ? new Set(args[onlyAt + 1].split(",")) : null;
export const out = resolve(args.find((arg, index) => !arg.startsWith("--") && (onlyAt < 0 || index !== onlyAt + 1)) ?? join(here, "..", "..", "docs", "images"));
mkdirSync(out, { recursive: true });

const { chromium } = createRequire(import.meta.url)("playwright");
// Always the same folder, so the paths in the pictures stay the same from one run to the next.
export const projects = join(tmpdir(), "tributary-docs", "Projects");
export const locks = await startLockServer({ port: 0 });
export let demos;
/** Demo repositories as they're made, for a shot that changes them. */
export const fresh = () => {
  rmSync(projects, { recursive: true, force: true });
  mkdirSync(projects, { recursive: true });
  demos = buildDemos(projects, { lockServer: locks.url });
  return demos;
};
fresh();
export const preview = await startPreview({ port: 0, quiet: true, env: demoEnv(demos) });
export const browser = await chromium.launch();

export const people = {
  maya: { GIT_AUTHOR_NAME: "Maya Chen", GIT_AUTHOR_EMAIL: "maya@example.com", GIT_COMMITTER_NAME: "Maya Chen", GIT_COMMITTER_EMAIL: "maya@example.com" },
  priya: { GIT_AUTHOR_NAME: "Priya Nair", GIT_AUTHOR_EMAIL: "priya@example.com", GIT_COMMITTER_NAME: "Priya Nair", GIT_COMMITTER_EMAIL: "priya@example.com" },
  rosa: { GIT_AUTHOR_NAME: "Rosa Bell", GIT_AUTHOR_EMAIL: "rosa@example.com", GIT_COMMITTER_NAME: "Rosa Bell", GIT_COMMITTER_EMAIL: "rosa@example.com" },
  theo: { GIT_AUTHOR_NAME: "Theo Park", GIT_AUTHOR_EMAIL: "theo@example.com", GIT_COMMITTER_NAME: "Theo Park", GIT_COMMITTER_EMAIL: "theo@example.com" },
};
export const git = (folder, args, who = people.maya, input) =>
  execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", env: { ...process.env, ...demoEnv(demos), ...who }, input }).trim();

/** A new window on the preview, opening `repo` (or the start screen without one). */
export async function open(repo, { theme = "dark", preview: fakes = {}, storage = {} } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 }, deviceScaleFactor: 2 });
  page.on("pageerror", (error) => console.error("  page error:", String(error)));
  await page.addInitScript(
    ([pick, fakes, storage, theme]) => {
      window.__PREVIEW__ = { pick, pullRequests: [], ...fakes };
      localStorage.setItem("tributary.fetch.auto", "false");
      // Not someone new: no welcome tour, no What's new.
      localStorage.setItem("tributary.whatsNew.seen", JSON.stringify("999.0.0"));
      localStorage.setItem("tributary.tours.off", "true");
      // Nor the offer to write commit messages with AI (its own smoke step shows it).
      localStorage.setItem("tributary.ai.offered", "true");
      localStorage.setItem("tributary.appearance", JSON.stringify({ theme }));
      for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, JSON.stringify(value));
    },
    [repo ?? null, fakes, storage, theme],
  );
  await page.goto(preview.url);
  if (repo) {
    await page.getByText("Open repository").first().click();
    await page.locator(".commit-row, .simple-view").first().waitFor({ timeout: 20_000 });
    // The notebook's submodule notice isn't what these are about.
    const notice = page.getByRole("button", { name: "Not now" });
    await notice.click({ timeout: 3000 }).catch(() => {});
  }
  return page;
}

export const row = (page, summary) => page.locator(".commit-row", { has: page.locator(".summary", { hasText: new RegExp(`^${summary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) }).first();
export const settle = (page, ms = 500) => page.waitForTimeout(ms);

/**
 * The studio on a branch for the FEAST-23 issue, with a team commit template, a new file
 * staged and a message written for it.
 */
export async function issueBranch() {
  const folder = fresh().studio;
  // Without the demo's own changes: just the new file.
  git(folder, ["stash", "push", "-q", "-u"]);
  git(folder, ["stash", "drop", "-q"]);
  git(folder, ["switch", "-q", "-c", "FEAST-23-tavern-sign"]);
  writeFileSync(join(folder, ".git", "team-template.txt"), "# Say what changed and why.\n\nWhy:\n\nHow to test:\n");
  git(folder, ["config", "commit.template", join(folder, ".git", "team-template.txt")]);
  writeFileSync(join(folder, "Notes.txt"), "Opening hours: noon till late\n");
  const page = await open(folder, { storage: { [`tributary.issueTracker:${folder}`]: { kind: "jira", site: "studio.atlassian.net", keys: ["FEAST"] } } });
  await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
  await page.getByRole("button", { name: "Stage all", exact: true }).click();
  await page.locator(".commit-box .commit-button", { hasText: "Commit 1 file" }).waitFor();
  await page.getByLabel("Commit summary").fill("Add the opening hours");
  await page.getByLabel("Commit description").fill("Why:\nGuests kept asking.\n\nHow to test:\nOpen the tavern level and read the sign.");
  return page;
}

/**
 * A teammate's work, `hoursAgo`, from a clone of `folder`'s remote: writes `files`, commits
 * them with `message` and pushes them to `to` (a branch, or a shelf's ref).
 */
export function teammate(folder, who, hoursAgo, message, files, to) {
  const origin = git(folder, ["remote", "get-url", "origin"]);
  const clone = join(projects, `clone-${who.GIT_AUTHOR_NAME.split(" ")[0].toLowerCase()}-${Date.now()}`);
  const date = `@${Math.floor(Date.now() / 1000) - hoursAgo * 3600} +0000`;
  const as = { ...who, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  execFileSync("git", ["clone", "-q", origin, clone], { env: { ...process.env, ...demoEnv(demos), ...as } });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(clone, file)), { recursive: true });
    writeFileSync(join(clone, file), text);
  }
  git(clone, ["add", "-A"], as);
  git(clone, ["commit", "-q", "-m", message], as);
  git(clone, ["push", "-q", "--no-verify", "origin", `HEAD:${to}`], as);
}
