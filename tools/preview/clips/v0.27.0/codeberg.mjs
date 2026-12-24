// 0.27.0's scenes of Codeberg and other Forgejo servers (see clips/v0.27.0.mjs).
import { STUDIO_PULL_REQUEST_CONVERSATIONS, STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS, studioCommitRuns } from "../../demo.mjs";
import { BRISK, press, rest } from "./common.mjs";

/** The window, without the sidebar: 16:10 below the toolbar. */
const WINDOW = { width: 1040, height: 734, storage: { "tributary.sidebar.open": false } };
const REGION = { x: 0, y: 84, width: 1040, height: 650 };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** The studio's page on GitHub, as it's called on Codeberg. */
const there = (url) =>
  url
    ?.replace("https://github.com/example/feast/pull/", "https://codeberg.org/example/feast/pulls/")
    .replace("/job/", "/jobs/")
    .replace("https://github.com/", "https://codeberg.org/") ?? null;

/** A studio pull request (or its details), as Codeberg has it. */
function onCodeberg(request) {
  const checks = Array.isArray(request.checks) ? request.checks.map((check) => ({ ...check, url: there(check.url) })) : request.checks;
  return { ...request, forge: "forgejo", url: there(request.url), checks };
}

/**
 * The studio's asset checks, one of which failed, and its Build, as Codeberg runs them: the
 * graphs, and the list in the commit's details.
 */
function codebergRuns() {
  const from = studioCommitRuns();
  const [build, assets] = from.runs;
  const runs = [assets, build].map((run) => ({ ...run, url: there(run.url), groups: run.groups.map((group) => ({ ...group, jobs: group.jobs.map((job) => ({ ...job, url: there(job.url) })) })) }));
  const checks = runs.flatMap((run) => run.groups.flatMap((group) => group.jobs.map(({ name, state, url, startedAt, finishedAt }) => ({ name, state, url, detail: null, startedAt, finishedAt, workflow: run.name, trigger: run.trigger }))));
  const site = { site: "Codeberg", forge: "forgejo", canRerun: true, url: "https://codeberg.org/example/feast/commit/main" };
  return { commitRuns: { ...from, ...site, runs, others: [] }, commitChecks: { ...site, checks } };
}

export default {
  /**
   * A commit's Forgejo Actions runs as graphs, from its CI dot: the check that failed says
   * why, and is run again from there.
   */
  async "codeberg-checks"({ open, point, pause, demos, record }) {
    const page = await open(demos.studio, { ...WINDOW, fakes: { ciStates: { "": "failure" }, ...codebergRuns() } });
    try {
      // Without the fades, each frame of which costs the recording much of a picture.
      await page.emulateMedia({ reducedMotion: "reduce" });
      const head = page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first();
      const box = await head.locator(".cell.description").boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.locator(".details .commit-checks .check-pips").waitFor({ timeout: 10_000 });
      const view = page.locator(".checks-view");
      const why = page.locator(".dialog.check-why");
      const failed = view.locator(".run-graph button.failure", { hasText: "Audio loudness" });
      await rest(page, CORNER);
      await page.waitForTimeout(900);
      await record(page, REGION, async () => {
        await pause(page, 700);
        await press(page, point, pause, head.locator(".graph-ci"), 1900);
        await press(page, point, pause, failed, 0);
        await why.locator(".check-why-line.error").first().waitFor({ timeout: 5000 });
        await pause(page, 2200);
        // Its job runs again: the graph says so once the window over it closes.
        await page.evaluate(() => {
          const { commitRuns, commitChecks } = window.__PREVIEW__;
          const again = { state: "pending", startedAt: new Date().toISOString(), finishedAt: null };
          const run = commitRuns.runs[0];
          Object.assign(run, again);
          for (const job of run.groups.flatMap((group) => group.jobs)) {
            if (job.name === "Audio loudness") Object.assign(job, again, { stepsDone: 1, steps: 4, step: "Check loudness" });
          }
          Object.assign(commitChecks.checks.find((check) => check.name === "Audio loudness"), again);
          run.groups.at(-1).jobs = [];
        });
        await press(page, point, pause, why.getByRole("button", { name: "Re-run job" }), 0);
        await page.locator(".toast", { hasText: "Running the job again" }).waitFor({ timeout: 5000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 1900);
      }, { fadeBack: true });
    } finally {
      await page.close();
    }
  },

  /**
   * A pull request on Codeberg: a comment on a line, under that line in the file's changes,
   * is answered there, and the pull request is left to merge by itself once its checks pass.
   */
  async "codeberg-pull-request"({ open, point, pause, demos, record }) {
    const request = onCodeberg(STUDIO_PULL_REQUEST_DETAILS[12]);
    const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
    // Its checks started a few minutes ago, and the Mac's build is still running.
    const checks = request.checks.map((check) => {
      if (!check.startedAt) return check;
      const running = check.name === "Build (macOS)";
      return { ...check, state: running ? "pending" : check.state, startedAt: ago(5), finishedAt: running ? null : ago(check.name === "Asset sizes" ? 4 : 1) };
    });
    const page = await open(demos.studio, {
      ...WINDOW,
      fakes: {
        pullRequests: STUDIO_PULL_REQUESTS.map(onCodeberg),
        pullRequestDetails: { 12: { ...request, checks } },
        conversations: structuredClone(STUDIO_PULL_REQUEST_CONVERSATIONS),
      },
    });
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const badge = page.locator(".commit-list .pr-badge", { hasText: "#12" }).first();
      await badge.waitFor({ timeout: 15_000 });
      await badge.click();
      const view = page.locator(".request-view");
      await view.locator(".request-checks-head .site-chip", { hasText: "Codeberg" }).waitFor({ timeout: 10_000 });
      const file = page.locator(".details .file", { hasText: "DefaultGame.ini" });
      await file.waitFor({ timeout: 10_000 });
      const changes = page.locator(".diff-view:not(.request-view)");
      await rest(page, CORNER);
      await page.waitForTimeout(900);
      await record(page, REGION, async () => {
        await pause(page, 900);
        await press(page, point, pause, file, 0);
        const reply = changes.getByRole("button", { name: "Reply" }).first();
        await reply.waitFor({ timeout: 5000 });
        await pause(page, 1300);
        await press(page, point, pause, reply, 300);
        await page.keyboard.type("It should: the installer shows it.", { delay: 40 });
        await pause(page, 300);
        await press(page, point, pause, changes.locator(".comment-box").getByRole("button", { name: "Reply" }), 0);
        await page.locator(".toast", { hasText: "Replied" }).waitFor({ timeout: 5000 });
        await pause(page, 1000);
        await press(page, point, pause, changes.getByRole("button", { name: /#12/ }).first(), 0);
        await view.getByRole("button", { name: "More ways to merge" }).waitFor({ timeout: 5000 });
        await pause(page, 700);
        await press(page, point, pause, view.getByRole("button", { name: "More ways to merge" }), 500);
        await press(page, point, pause, page.getByRole("menuitemcheckbox", { name: "Merge when checks pass" }), 0);
        await page.locator(".toast", { hasText: "merges by itself once its checks pass" }).waitFor({ timeout: 5000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 1900);
      }, { fadeBack: true });
    } finally {
      await page.close();
    }
  },
};
