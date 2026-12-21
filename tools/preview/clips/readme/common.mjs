// What the README's recordings share (clips/readme.mjs): their size, the window, the pointer's
// moves, the team's commits and pull requests, and `again` for a release note's scene.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { STUDIO_PULL_REQUEST_CONVERSATIONS, STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS } from "../../demo.mjs";

/**
 * How wide the recordings are: the README shows each beside its words, about half the page
 * wide, and these are twice that, for sharp screens.
 */
const WIDTH = 960;
export const beside = (more = {}) => ({ width: WIDTH, ...more });

/** A window a little smaller than usual, so a close-up of it shows everything bigger. */
export const WINDOW = { width: 1120, height: 700, storage: { "tributary.sidebar.open": false } };

/** Where the pointer waits: off what's recorded, in the window's bottom right corner. */
export const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** The middle of `target` (a locator, or { x, y }). */
async function middle(target) {
  if ("x" in target && !("boundingBox" in target)) return { ...target };
  const box = await target.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Moves the pointer to `target` in about `ms`, easing in and out, as someone who knows where they're going would. */
export async function glide(page, target, { ms = 320, dx = 0, dy = 0 } = {}) {
  const end = await middle(target);
  end.x += dx;
  end.y += dy;
  const from = page.pointerAt;
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    await page.mouse.move(from.x + (end.x - from.x) * eased, from.y + (end.y - from.y) * eased);
    await page.waitForTimeout(ms / steps);
  }
  page.pointerAt = end;
}

/** Glides to `target` and clicks it, then waits `ms` for what it does to show. */
export async function tap(page, target, ms = 0, options = {}) {
  await glide(page, target, options);
  await page.waitForTimeout(80);
  await page.mouse.click(page.pointerAt.x, page.pointerAt.y, { button: options.button ?? "left" });
  if (ms) await page.waitForTimeout(ms);
}

/** Drags from where the pointer is to `target`, in about `ms`. */
export async function drag(page, target, ms = 500) {
  await page.mouse.down();
  await page.waitForTimeout(80);
  await glide(page, target, { ms });
  await page.waitForTimeout(150);
  await page.mouse.up();
}

/** Types `text` briskly. */
export const type = (page, text) => page.keyboard.type(text, { delay: 35 });

/** Parks the pointer in the corner, out of the recording. */
export async function park(page) {
  page.pointerAt = { ...CORNER };
  await page.mouse.move(CORNER.x, CORNER.y);
}

/** The part of the window `locator` covers, `pad` pixels bigger all round, kept inside the window. */
export async function around(page, locator, pad = 0, { maxHeight = Infinity } = {}) {
  const box = await locator.boundingBox();
  const x = Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  const width = Math.min(WINDOW.width - x, Math.ceil(box.width + 2 * pad));
  const height = Math.min(WINDOW.height - y, Math.ceil(Math.min(box.height + 2 * pad, maxHeight)));
  return { x, y, width, height };
}

/** Opens a menu in the window's own menu bar and chooses `item` (in its `submenu`, if given). */
export async function menu(page, name, item, submenu) {
  await page.locator(".menu-bar-item", { hasText: name }).dispatchEvent("mousedown", { button: 0 });
  if (submenu) await page.locator(".menu-item", { hasText: submenu }).hover();
  await page.locator(".menu-item", { hasText: item }).last().click();
}

/** Closes the details panel, for the room. */
export const closeDetails = (page) => page.getByRole("button", { name: "Close details" }).click({ timeout: 2000 }).catch(() => {});

/** A row of the commit list, by its summary. */
export const row = (page, summary) => page.locator(".commit-row", { hasText: summary }).first();

/** Someone on the team, as git's environment, so whoever records never shows. */
const as = (name, email) => ({ ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email });
const MAYA = as("Maya Chen", "maya@example.com");
export const ROSA = as("Rosa Bell", "rosa@example.com");
export const PRIYA = as("Priya Nair", "priya@example.com");

/** git in a demo repository. */
export const git = (repo, args, env = MAYA) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", env }).trim();

/** A teammate's commit pushed to `to` on the repository's remote, from a clone of it. */
export function teammate(repo, env, message, files, to = "main") {
  const clone = join(repo, "..", `clone-${Date.now()}`);
  execFileSync("git", ["clone", "-q", git(repo, ["remote", "get-url", "origin"]), clone], { env });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(clone, file)), { recursive: true });
    writeFileSync(join(clone, file), text);
  }
  git(clone, ["add", "-A"], env);
  git(clone, ["commit", "-q", "-m", message], env);
  git(clone, ["push", "-q", "--no-verify", "origin", `HEAD:${to}`], env);
}

/** The studio's pull requests, as GitHub has them (or Codeberg, with `forge`). */
export function requests(forge) {
  const codeberg = (url) => url?.replace("https://github.com/example/feast/pull/", "https://codeberg.org/example/feast/pulls/").replace("https://github.com/", "https://codeberg.org/");
  const move = (request) => {
    if (!forge) return request;
    const checks = Array.isArray(request.checks) ? request.checks.map((check) => ({ ...check, url: codeberg(check.url) })) : request.checks;
    return { ...request, forge, url: codeberg(request.url), checks };
  };
  return {
    pullRequests: STUDIO_PULL_REQUESTS.map(move),
    pullRequestDetails: Object.fromEntries(Object.entries(STUDIO_PULL_REQUEST_DETAILS).map(([number, request]) => [number, move(request)])),
    conversations: structuredClone(STUDIO_PULL_REQUEST_CONVERSATIONS),
  };
}

/** A window smaller than the release notes', for their whole-window recordings: in the README's close-up, everything shows bigger. */
export const NEAR = { width: 960, height: 600 };

/**
 * A release note's scene (clips/v<version>.mjs), recorded again for the README: as wide as
 * the README's others, and with `window`, in a window that size, recorded whole or only its
 * `region`.
 */
export function again(scene, { window = null, region = null } = {}) {
  return ({ open, record, ...rest }) =>
    scene({
      ...rest,
      open: (repo, options) => open(repo, window ? { ...options, ...window } : options),
      record: (page, sceneRegion, actions, options) =>
        record(page, region ?? (window ? { x: 0, y: 0, ...page.viewportSize() } : sceneRegion), actions, { ...options, width: WIDTH }),
    });
}
