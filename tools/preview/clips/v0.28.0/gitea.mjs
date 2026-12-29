// 0.28.0's scene of a Gitea server's jobs (see clips/v0.28.0.mjs).
import { execFileSync } from "node:child_process";
import { studioCommitRuns } from "../../demo.mjs";
import { BRISK, press, rest } from "../v0.27.0/common.mjs";

/** The window, without the sidebar: 16:10 below the toolbar. */
const WINDOW = { width: 1040, height: 734, storage: { "tributary.sidebar.open": false } };
const REGION = { x: 0, y: 84, width: 1040, height: 650 };

/** The bottom right corner of the window: where the pointer waits. */
const CORNER = { x: WINDOW.width - 1, y: WINDOW.height - 1 };

/** The studio's own server, which runs Gitea. */
const SERVER = "gitea.example.org";

/** The check that failed. */
const FAILED = "Audio loudness";

/** The studio's asset checks, one of which failed, and its Build, as its Gitea server has them. */
function giteaChecks() {
  const [build, assets] = studioCommitRuns().runs;
  const checks = [assets, build].flatMap((run) =>
    run.groups.flatMap((group) =>
      group.jobs.map(({ name, state, url, startedAt, finishedAt }) => ({
        name,
        state,
        url: url?.replace("/job/", "/jobs/").replace("https://github.com/", `https://${SERVER}/`) ?? null,
        detail: null,
        startedAt,
        finishedAt,
        workflow: run.name,
        trigger: run.trigger,
      })),
    ),
  );
  return { site: SERVER, forge: "forgejo", canRerun: true, url: `https://${SERVER}/example/feast/commit/main`, checks };
}

export default {
  /** Why a job failed on a Gitea server: its log, from the commit's checks, and the job run again. */
  async "gitea-jobs"({ open, point, pause, demos, record }) {
    const git = (...args) => execFileSync("git", ["-C", demos.studio, ...args], { encoding: "utf8" }).trim();
    const was = git("remote", "get-url", "origin");
    git("remote", "set-url", "origin", `https://${SERVER}/example/feast.git`);
    const page = await open(demos.studio, { ...WINDOW, fakes: { ciStates: { "": "failure" }, commitChecks: giteaChecks() } });
    try {
      // Without the fades, each frame of which costs the recording much of a picture.
      await page.emulateMedia({ reducedMotion: "reduce" });
      const head = page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first();
      const box = await head.locator(".cell.description").boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const failed = page.locator(".details .commit-checks .commit-check.failure .commit-check-row", { hasText: FAILED });
      await failed.waitFor({ timeout: 10_000 });
      const why = page.locator(".dialog.check-why");
      await rest(page, CORNER);
      await page.waitForTimeout(900);
      await record(page, REGION, async () => {
        await pause(page, 1100);
        await press(page, point, pause, failed.locator(".check-why-chip"), 0);
        await why.locator(".check-why-line.error").first().waitFor({ timeout: 5000 });
        await pause(page, 2600);
        // Its job runs again: the commit's checks say so once the window over them closes.
        await page.evaluate((name) => {
          const check = window.__PREVIEW__.commitChecks.checks.find((check) => check.name === name);
          Object.assign(check, { state: "pending", startedAt: new Date().toISOString(), finishedAt: null });
        }, FAILED);
        await press(page, point, pause, why.getByRole("button", { name: "Re-run job" }), 0);
        await page.locator(".toast", { hasText: "Running the job again" }).waitFor({ timeout: 5000 });
        await point(page, CORNER, { pace: BRISK });
        await pause(page, 2000);
      }, { fadeBack: true });
    } finally {
      await page.close();
      git("remote", "set-url", "origin", was);
    }
  },
};
