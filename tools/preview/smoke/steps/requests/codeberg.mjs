// The smoke test's pull request steps, continued: pull requests and checks on Codeberg, as on any Forgejo server.
import { STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS } from "../../../demo.mjs";
import { github } from "./kit.mjs";

/** Runs after `requests/sites.mjs`, on the same window and demos. */
export default async function ({ page, step, accessible, expect, dismissToast }) {
  await step("changes a pull request on Codeberg: a draft, reviewers, an answer on a line and merging by itself, and merges it with Codeberg's own summary", async () => {
    const there = (url) => url?.replace("https://github.com/example/feast/pull/", "https://codeberg.org/example/feast/pulls/").replace("https://github.com/", "https://codeberg.org/") ?? null;
    const onCodeberg = (pr) => ({
      ...pr,
      forge: "forgejo",
      url: there(pr.url),
      ...(Array.isArray(pr.checks) ? { checks: pr.checks.map((check) => ({ ...check, url: there(check.url) })) } : {}),
    });
    await page.evaluate(
      ({ list, details }) => Object.assign(window.__PREVIEW__, { pullRequests: list, pullRequestDetails: details }),
      { list: STUDIO_PULL_REQUESTS.map(onCodeberg), details: { 12: onCodeberg(STUDIO_PULL_REQUEST_DETAILS[12]) } },
    );
    await page.keyboard.press("F5");
    await page.locator(".pr-badge", { hasText: "#12" }).first().click();
    const view = page.locator(".request-view");
    await view.getByRole("button", { name: "Open on Codeberg" }).waitFor({ timeout: 10_000 });
    await view.locator(".request-checks-head .site-chip", { hasText: "Codeberg" }).waitFor({ timeout: 5000 });
    const merge = view.locator(".request-status button", { hasText: "Merge…" });
    await merge.waitFor({ timeout: 5000 });
    // Back to a draft, which can't be merged, and ready again.
    await view.locator(".request-toolbar").getByRole("button", { name: "More" }).click();
    await page.locator(".menu-item", { hasText: "Back to draft" }).click();
    await page.locator(".toast", { hasText: "#12 is a draft again" }).waitFor({ timeout: 5000 });
    const ready = view.getByRole("button", { name: "Ready for review" });
    await ready.waitFor({ timeout: 5000 });
    expect((await merge.count()) === 0, "a draft on Codeberg offers merging");
    await dismissToast();
    await ready.click();
    await page.locator(".toast", { hasText: "#12 is ready for review" }).waitFor({ timeout: 5000 });
    await merge.waitFor({ timeout: 5000 });
    await dismissToast();
    // People and teams can be asked, apart by spaces or commas.
    await view.getByRole("button", { name: "Ask for review…" }).click();
    const who = view.getByLabel("Who to ask");
    expect((await who.getAttribute("placeholder")).includes("teams"), `the placeholder is ${await who.getAttribute("placeholder")}`);
    await who.fill("theo, @studio/artists");
    await accessible("asking for a review on Codeberg");
    await view.getByRole("button", { name: "Ask", exact: true }).click();
    await page.locator(".toast", { hasText: "Asked theo, @studio/artists to review #12" }).waitFor({ timeout: 5000 });
    await who.waitFor({ state: "detached", timeout: 5000 });
    await dismissToast();
    // An answer to a comment on a line goes into its thread.
    const lines = view.locator(".request-comment");
    await lines.filter({ hasText: "DefaultGame.ini:3" }).first().waitFor({ timeout: 5000 });
    await view.locator(".request-reply").first().click();
    await view.getByLabel("Your reply").fill("It's in the notes on Codeberg.");
    await view.locator(".comment-box").getByRole("button", { name: "Reply" }).click();
    await page.locator(".toast", { hasText: "Replied" }).waitFor({ timeout: 5000 });
    await lines.and(page.locator(".reply")).filter({ hasText: "It's in the notes on Codeberg." }).waitFor({ timeout: 5000 });
    await dismissToast();
    // Merging by itself once its checks pass, and not any more.
    const waiting = page.getByRole("menuitemcheckbox", { name: "Merge when checks pass" });
    for (const [checked, said] of [["false", "#12 merges by itself once its checks pass"], ["true", "#12 won't merge by itself"]]) {
      await view.getByRole("button", { name: "More ways to merge" }).click();
      await waiting.waitFor({ timeout: 5000 });
      expect((await waiting.getAttribute("aria-checked")) === checked, `Merge when checks pass is ${await waiting.getAttribute("aria-checked")}, not ${checked}`);
      await waiting.click();
      await page.locator(".toast", { hasText: said }).waitFor({ timeout: 5000 });
      await dismissToast();
    }
    const found = await github(view);
    expect(found.length === 0, `a Codeberg pull request says ${JSON.stringify(found)}`);
    await merge.click();
    const dialog = page.locator(".dialog", { hasText: "Merge pull request #12?" });
    await dialog.getByText("on Codeberg").waitFor({ timeout: 5000 });
    const summary = dialog.getByLabel(/summary$/i);
    expect((await summary.inputValue()) === "", `the summary starts as "${await summary.inputValue()}", not Codeberg's own`);
    await dialog.locator("button.primary-button").click();
    await page.locator(".toast", { hasText: "Merged #12" }).waitFor({ timeout: 5000 });
    const merged = await page.evaluate(() => window.__PREVIEW__.merged);
    expect(merged?.number === 12 && merged.title === "", JSON.stringify(merged));
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // As it was, for the steps after this one.
    await page.evaluate(
      ({ list, details }) => Object.assign(window.__PREVIEW__, { pullRequests: list, pullRequestDetails: details }),
      { list: STUDIO_PULL_REQUESTS, details: STUDIO_PULL_REQUEST_DETAILS },
    );
    await page.keyboard.press("F5");
    await dismissToast();
  });

  await step("says why a commit's check failed on Codeberg, runs it again, shows its run as a graph, and what an older server can't do", async () => {
    const job = (place, name, state) => ({ name, state, url: `https://codeberg.org/example/feast/actions/runs/7/jobs/${place}`, detail: null, startedAt: null, finishedAt: null, workflow: "Checks", trigger: "on push" });
    const was = await page.evaluate(
      (checks) => {
        const was = { commitChecks: window.__PREVIEW__.commitChecks, checkLog: window.__PREVIEW__.checkLog, commitRuns: window.__PREVIEW__.commitRuns };
        window.__PREVIEW__.commitChecks = checks;
        return was;
      },
      { site: "Codeberg", forge: "forgejo", canRerun: true, url: "https://codeberg.org/example/feast/commit/main", checks: [job(1, "test (mac)", "failure"), job(0, "build", "success")] },
    );
    const again = async () => {
      await page.locator(".commit-row", { hasNot: page.locator(".ref-pill.current") }).nth(2).click();
      await page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first().click();
    };
    try {
      await again();
      const checks = page.locator(".details .commit-checks");
      const row = checks.locator(".commit-check.failure .commit-check-row", { hasText: "test (mac)" });
      await row.locator(".check-why-chip", { hasText: "Why?" }).waitFor({ timeout: 10_000 });
      await checks.getByRole("button", { name: "Re-run failed" }).click();
      await page.locator(".toast", { hasText: "Running the failed jobs again" }).waitFor({ timeout: 5000 });
      await dismissToast();
      await row.click();
      const why = page.locator(".dialog.check-why");
      await why.getByRole("heading", { name: "test (mac) failed" }).waitFor({ timeout: 5000 });
      await why.locator(".check-why-line.error").first().waitFor({ timeout: 5000 });
      await why.getByRole("button", { name: "Open on Codeberg" }).waitFor({ timeout: 5000 });
      const found = await github(why);
      expect(found.length === 0, `why a Codeberg check failed says ${JSON.stringify(found)}`);
      await why.getByRole("button", { name: "Re-run job" }).click();
      await page.locator(".toast", { hasText: "Running the job again: test (mac)" }).waitFor({ timeout: 5000 });
      expect((await page.evaluate(() => window.__PREVIEW__.reranJobs)).at(-1).endsWith("/actions/runs/7/jobs/1"), "it didn't run the check's job again");
      await dismissToast();

      // Its run as a graph: the tests after the build, and publishing, which waits for them.
      const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
      const ran = (place, name, state, more = {}) => ({ name, state, url: `https://codeberg.org/example/feast/actions/runs/7/jobs/${place}`, startedAt: at(6), finishedAt: state === "pending" ? null : at(4), stepsDone: 0, steps: 0, step: null, why: null, ...more });
      const group = (key, needs, jobs) => ({ key, name: key, needs, matrix: jobs.length > 1, jobs });
      await page.evaluate((runs) => (window.__PREVIEW__.commitRuns = runs), {
        runs: [
          {
            name: "Checks",
            trigger: "on push to main",
            url: "https://codeberg.org/example/feast/actions/runs/7",
            state: "pending",
            startedAt: at(8),
            finishedAt: null,
            groups: [
              group("build", [], [ran(0, "build", "success")]),
              group("test", ["build"], [ran(1, "test (mac)", "failure"), ran(2, "test (linux)", "pending", { stepsDone: 1, steps: 4, step: "Unit tests" })]),
              group("publish", ["test"], []),
            ],
          },
        ],
        others: [],
        canRerun: true,
        signedIn: true,
        site: "Codeberg",
        forge: "forgejo",
        url: "https://codeberg.org/example/feast/commit/main",
      });
      await checks.getByRole("button", { name: "Open", exact: true }).click();
      const graphs = page.locator(".checks-view");
      const run = graphs.locator(".run-card", { hasText: "on push to main" });
      await run.locator(".run-job.running .run-step-name", { hasText: "Unit tests" }).waitFor({ timeout: 10_000 });
      expect((await run.locator(".run-card-job.waiting").count()) === 1, "publishing isn't waiting for the tests");
      await page.waitForFunction(() => document.querySelectorAll(".checks-view .run-edge path").length === 2, null, { timeout: 5000 });
      await graphs.getByRole("button", { name: "Open on Codeberg" }).waitFor({ timeout: 5000 });
      await graphs.getByRole("button", { name: "Re-run failed" }).waitFor({ timeout: 5000 });
      const said = await github(graphs);
      expect(said.length === 0, `a Codeberg run says ${JSON.stringify(said)}`);
      await accessible("a Forgejo run as a graph");
      await page.keyboard.press("Escape");
      await graphs.waitFor({ state: "detached", timeout: 5000 });

      // A server too old to give its jobs' logs or run them again: the window says to do it there.
      await page.evaluate(() => (window.__PREVIEW__.checkLog = { steps: [], step: null, lines: [], cut: false, missing: "Its log is on Codeberg: open it there.", canRerun: false, signedIn: true }));
      await row.click();
      await why.getByText("Its log is on Codeberg: open it there.").waitFor({ timeout: 5000 });
      const rerun = why.getByRole("button", { name: "Re-run job" });
      expect(await rerun.isDisabled(), "it offers to run a job again on a server that can't");
      expect((await rerun.getAttribute("title")) === "Tributary can't run Codeberg's jobs again yet: run it there.", `Re-run job says ${await rerun.getAttribute("title")}`);
      await accessible("why a check failed, on an older Forgejo server");
      await page.keyboard.press("Escape");
      await why.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      await page.evaluate((was) => Object.assign(window.__PREVIEW__, was), was);
      await again();
    }
  });
}
