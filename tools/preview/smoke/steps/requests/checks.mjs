// The smoke test's pull request steps, continued: checks' colours, failed and cancelled checks and why, running them again, the checks graph, and Bitbucket's pipelines.
import { studioCommitRuns } from "../../../demo.mjs";
import { github, requestsKit } from "./kit.mjs";

/** Runs after `requests.mjs`'s sidebar step, on the same window and demos. */
export default async function ({ page, errors, step, accessible, expect, dismissToast, row }) {
  const { onNamesLine } = requestsKit({ expect });

  await step("colours checks as you pick, and as the theme does again", async () => {
    // A pull request whose checks failed, in the failed checks' colour: the theme's, yours, then the theme's.
    const badge = page.locator(".commit-list .pr-badge.failure").first();
    const fill = () => badge.evaluate((element) => getComputedStyle(element).backgroundColor);
    const theirs = await fill();
    const role = await page.evaluate(() => document.documentElement.style.getPropertyValue("--check-failure"));
    await page.keyboard.press("Control+,");
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    await settings.locator(".settings-nav").getByText("Appearance").click();
    await settings.getByLabel("Failed checks' colour").fill("#cc00ff");
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--check-failure") === "#cc00ff", null, { timeout: 5000 });
    expect((await fill()) === "rgb(204, 0, 255)", `the badge is ${await fill()}, not the colour picked`);
    await settings.locator(".check-colors").scrollIntoViewIfNeeded();
    await accessible("the checks' colours in Settings");
    await settings.getByRole("button", { name: "The theme's", exact: true }).click();
    await page.waitForFunction((role) => document.documentElement.style.getPropertyValue("--check-failure") === role, role, { timeout: 5000 });
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
    expect((await fill()) === theirs, `the badge is ${await fill()}, not the theme's ${theirs}`);
  });

  await step("shows a commit's failed check, and runs it again", async () => {
    // The checked-out commit (every commit has the checks above).
    await page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first().click();
    const checks = page.locator(".details .commit-checks");
    await checks.getByText("Audio loudness").first().waitFor({ timeout: 10_000 });
    await accessible("a commit's checks, one failed");
    await checks.getByRole("button", { name: "Re-run failed" }).click();
    await page.locator(".toast", { hasText: "Running the failed jobs again" }).waitFor({ timeout: 5000 });
    await dismissToast();
  });

  await step("says why a check failed, and runs its job again", async () => {
    // The failed check's row says Why?, and opens a window with its job's steps, the failed
    // one marked, and the end of its log, scrolled to its end, the errors marked.
    const row = page.locator(".details .commit-check.failure .commit-check-row");
    await row.locator(".check-why-chip", { hasText: "Why?" }).waitFor({ timeout: 5000 });
    await onNamesLine(row, "a commit's checks");
    await row.click();
    const why = page.locator(".dialog.check-why");
    await why.getByRole("heading", { name: "Audio loudness failed" }).waitFor({ timeout: 5000 });
    await why.locator(".check-why-line.error", { hasText: "2 files are louder than -14 LUFS" }).waitFor({ timeout: 5000 });
    await why.locator(".check-why-said", { hasText: /^Checks, on push to main · at step 4 of 5$/ }).waitFor({ timeout: 5000 });
    expect((await why.locator(".check-why-steps li.failed-here").textContent()) === "Check loudness", "the failed step isn't the one marked");
    const log = why.locator(".check-why-log");
    expect(await log.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1), "the log doesn't start at its end");
    expect((await page.evaluate(() => window.__PREVIEW__.askedLogs)).at(-1).endsWith("/actions/runs/32"), "it didn't ask for the check's log");
    await accessible("why a check failed");
    await why.getByRole("button", { name: "Re-run job" }).click();
    await page.locator(".toast", { hasText: "Running the job again: Audio loudness" }).waitFor({ timeout: 5000 });
    await why.waitFor({ state: "detached", timeout: 5000 });
    expect((await page.evaluate(() => window.__PREVIEW__.reranJobs)).at(-1).endsWith("/actions/runs/32"), "it didn't run the check's job again");
    await dismissToast();
  });

  await step("runs a commit's cancelled check again, from its details and from why it was cancelled", async () => {
    // Nothing failed, but GitHub had no machine free for one job: it was cancelled, and can be
    // run again all the same (Tributary's own checks often have one like it).
    const cancelled = {
      site: "GitHub",
      forge: "github",
      canRerun: true,
      checks: [
        { name: "Rust (Linux)", state: "success", url: "https://github.com/example/feast/actions/runs/50/job/1", detail: null, startedAt: null, finishedAt: null, workflow: "Checks", trigger: "on push to main" },
        { name: "Rust (macOS)", state: "cancelled", url: "https://github.com/example/feast/actions/runs/50/job/2", detail: null, startedAt: null, finishedAt: null, workflow: "Checks", trigger: "on push to main" },
        { name: "Smoke test", state: "success", url: "https://github.com/example/feast/actions/runs/50/job/3", detail: null, startedAt: null, finishedAt: null, workflow: "Checks", trigger: "on push to main" },
      ],
    };
    const was = await page.evaluate((checks) => {
      const was = { commitChecks: window.__PREVIEW__.commitChecks };
      Object.assign(window.__PREVIEW__, { commitChecks: checks, rerunSaid: "Running the cancelled jobs again" });
      return was;
    }, cancelled);
    try {
      // Another commit, then the checked-out one again, so its checks are read again.
      await page.locator(".commit-row", { hasNot: page.locator(".ref-pill.current") }).nth(2).click();
      await page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first().click();
      const checks = page.locator(".details .commit-checks");
      // The cancelled one is listed (it needs a look), with Why?, in grey, not red.
      const row = checks.locator(".commit-check.cancelled .commit-check-row", { hasText: "Rust (macOS)" });
      await row.waitFor({ timeout: 10_000 });
      const chip = row.locator(".check-why-chip", { hasText: "Why?" });
      await chip.waitFor({ timeout: 5000 });
      const colour = await chip.evaluate((element) => getComputedStyle(element).color);
      const failedColour = await page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.color = "var(--danger-text)";
        document.body.append(probe);
        const found = getComputedStyle(probe).color;
        probe.remove();
        return found;
      });
      expect(colour !== failedColour, "a cancelled check's Why? is in the failed checks' red");
      expect((await row.getAttribute("title")) === "Rust (macOS): why it was cancelled", `the row says ${await row.getAttribute("title")}`);
      // Named for what it runs again.
      const again = checks.getByRole("button", { name: "Re-run cancelled" });
      expect((await again.getAttribute("title")) === "Run the cancelled jobs again", `Re-run cancelled says ${await again.getAttribute("title")}`);
      expect((await checks.getByRole("button", { name: "Re-run failed" }).count()) === 0, "it offers to re-run failed checks, with none failed");
      await accessible("a commit's checks, one cancelled");
      await again.click();
      await page.locator(".toast", { hasText: "Running the cancelled jobs again" }).waitFor({ timeout: 5000 });
      expect((await page.evaluate(() => window.__PREVIEW__.reranChecks ?? [])).length > 0, "it didn't ask to run them again");
      await dismissToast();

      // Its row opens the window saying why, with its job's steps and log, to run it again.
      await row.click();
      const why = page.locator(".dialog.check-why");
      await why.getByRole("heading", { name: "Rust (macOS) was cancelled" }).waitFor({ timeout: 5000 });
      expect((await page.evaluate(() => window.__PREVIEW__.askedLogs)).at(-1).endsWith("/actions/runs/50/job/2"), "it didn't ask for the cancelled job's log");
      await accessible("why a check was cancelled");
      await why.getByRole("button", { name: "Re-run job" }).click();
      await page.locator(".toast", { hasText: "Running the job again: Rust (macOS)" }).waitFor({ timeout: 5000 });
      await why.waitFor({ state: "detached", timeout: 5000 });
      expect((await page.evaluate(() => window.__PREVIEW__.reranJobs)).at(-1).endsWith("/actions/runs/50/job/2"), "it didn't run the cancelled job again");
      await dismissToast();

      // As graphs: only a cancelled job, so the button says so; the job says why it stopped,
      // and runs again from its window.
      const runs = studioCommitRuns();
      runs.runs = runs.runs.filter((run) => run.name === "Smoke tests");
      await page.evaluate((runs) => Object.assign(window.__PREVIEW__, { commitRuns: runs }), runs);
      await checks.getByRole("button", { name: "Open", exact: true }).click();
      const view = page.locator(".checks-view");
      const rerun = view.getByRole("button", { name: "Re-run cancelled" });
      await rerun.waitFor({ timeout: 10_000 });
      expect((await rerun.getAttribute("title")) === "Run the cancelled jobs again", `the checks' Re-run cancelled says ${await rerun.getAttribute("title")}`);
      const job = view.locator(".run-job.cancelled", { hasText: "macOS" });
      expect((await job.getAttribute("title")) === "Smoke (macOS): why it was cancelled", `the cancelled job says ${await job.getAttribute("title")}`);
      await job.click();
      await why.getByRole("heading", { name: "Smoke (macOS) was cancelled" }).waitFor({ timeout: 5000 });
      await why.locator(".check-why-said", { hasText: "GitHub had no machine free to run it" }).waitFor({ timeout: 5000 });
      await why.getByRole("button", { name: "Re-run job" }).click();
      await page.locator(".toast", { hasText: "Running the job again: Smoke (macOS)" }).waitFor({ timeout: 5000 });
      expect((await page.evaluate(() => window.__PREVIEW__.reranJobs)).at(-1).endsWith("/43/job/10"), "it didn't run the cancelled job again");
      await dismissToast();
      // Both kinds: the button names both.
      await page.evaluate((runs) => Object.assign(window.__PREVIEW__, { commitRuns: runs }), studioCommitRuns());
      await view.getByRole("button", { name: "Refresh the checks" }).click();
      await view.getByRole("button", { name: "Re-run failed and cancelled" }).waitFor({ timeout: 10_000 });
      await page.keyboard.press("Escape");
      await view.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      await page.evaluate((was) => {
        delete window.__PREVIEW__.rerunSaid;
        delete window.__PREVIEW__.commitRuns;
        Object.assign(window.__PREVIEW__, was);
      }, was);
      await page.locator(".commit-row", { hasNot: page.locator(".ref-pill.current") }).nth(2).click();
      await page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first().click();
    }
  });

  await step("shows a commit's checks as a graph of each run, and opens a job's page", async () => {
    await page.evaluate((runs) => Object.assign(window.__PREVIEW__, { commitRuns: runs }), studioCommitRuns());
    const current = page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first();
    await page.locator(".details .commit-checks").getByRole("button", { name: "Open", exact: true }).click();
    const view = page.locator(".checks-view");
    const build = view.locator(".run-card", { hasText: "Build" }).first();
    // The platforms in one box, the one still running at its step, and the jobs still waiting.
    await build.locator(".run-group", { hasText: "3 jobs" }).waitFor({ timeout: 10_000 });
    await build.locator(".run-job.running .run-step-name", { hasText: "Cook the tavern level" }).waitFor({ timeout: 5000 });
    expect((await build.locator(".run-card-job.waiting").count()) === 2, "the jobs still waiting aren't shown");
    // A line from each group to each that waits for it, left to right: Version and Lint to
    // Build, Build to Package, Package to Upload.
    await page.waitForFunction(() => document.querySelector(".checks-view .run-card")?.querySelectorAll(".run-edge path").length === 4, null, { timeout: 5000 });
    const ends = await build.locator(".run-edge path").evaluateAll((paths) => paths.map((path) => path.getAttribute("d").match(/^M([\d.]+) [\d.]+ C.* ([\d.]+) [\d.]+$/)));
    expect(ends.every((found) => found && Number(found[1]) < Number(found[2])), `a line doesn't go left to right: ${JSON.stringify(ends)}`);
    // Wider than the view beside the panels: the graph scrolls rather than squeezing, with an
    // arrow on the side there's more of.
    const graph = build.locator(".run-graph-scroll");
    expect(await graph.evaluate((element) => element.scrollWidth > element.clientWidth), "the Build graph was squeezed to fit");
    await build.locator(".run-graph-more.right").click();
    await build.locator(".run-graph-more.left").waitFor({ timeout: 5000 });
    expect(await graph.evaluate((element) => element.scrollLeft > 0), "the arrow didn't scroll the graph");
    await view.locator(".checks-count.failure", { hasText: "1 failed" }).waitFor({ timeout: 5000 });
    // A run GitHub calls failed with no job failed, only one stopped: cancelled, saying why.
    const smoke = view.locator(".run-card", { hasText: "Smoke tests" });
    expect(await smoke.evaluate((card) => card.classList.contains("cancelled")), "a run with no job failed shows as failed");
    await smoke.locator(".run-job.cancelled .run-job-detail", { hasText: "GitHub had no machine free to run it" }).waitFor({ timeout: 5000 });
    await accessible("a commit's checks as graphs");
    // A failed job says why, with its page a click away; a job that passed opens its page.
    await view.locator(".run-card-job", { hasText: "Audio loudness" }).click();
    const why = page.locator(".dialog.check-why");
    await why.locator(".check-why-said", { hasText: /^Asset checks, on push to main · after 2m 0s · at step 4 of 5$/ }).waitFor({ timeout: 5000 });
    await why.getByRole("button", { name: "Open on GitHub" }).click();
    expect((await page.evaluate(() => window.__PREVIEW__.opened)).some((url) => url.endsWith("/42/job/7")), "the job's page didn't open");
    await page.keyboard.press("Escape");
    await why.waitFor({ state: "detached", timeout: 5000 });
    expect(await view.isVisible(), "Esc closed the checks under the window too");
    await view.locator(".run-card-job", { hasText: "Texture sizes" }).click();
    expect((await page.evaluate(() => window.__PREVIEW__.opened)).some((url) => url.endsWith("/42/job/6")), "a job's page didn't open");
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // The commit's menu opens them too.
    await current.click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Show checks" }).click();
    await view.locator(".run-card", { hasText: "Asset checks" }).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    // And its CI dot in the list, which selects the commit too: here, one further down.
    const older = page.locator(".commit-row", { has: page.locator(".graph-ci") }).nth(3);
    await older.locator(".graph-ci").click();
    await view.locator(".run-card", { hasText: "Asset checks" }).waitFor({ timeout: 10_000 });
    expect(await older.evaluate((row) => row.classList.contains("selected")), "clicking the dot didn't select its commit");
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    await current.click();
  });

  await step("shows a Bitbucket commit's pipelines in Bitbucket's words", async () => {
    // As the backend reads them from Bitbucket: each pipeline a run, its steps its jobs, and
    // the site Bitbucket.
    const web = "https://bitbucket.org/northwind/feast";
    const runs = studioCommitRuns();
    Object.assign(runs, { site: "Bitbucket", forge: "bitbucket", url: `${web}/commits/main` });
    runs.runs = runs.runs.map((run, index) => ({
      ...run,
      name: `Pipeline #${41 + index}`,
      url: `${web}/pipelines/results/${41 + index}`,
      groups: run.groups.map((group) => ({ ...group, jobs: group.jobs.map((job, at) => ({ ...job, url: `${web}/pipelines/results/${41 + index}/steps/%7B${group.key}-${at}%7D`, why: null })) })),
    }));
    const checks = { site: "Bitbucket", forge: "bitbucket", canRerun: true, checks: runs.runs.flatMap((run) => run.groups.flatMap((group) => group.jobs.map((job) => ({ name: job.name, state: job.state, url: job.url, detail: null, startedAt: job.startedAt, finishedAt: job.finishedAt, workflow: run.name, trigger: run.trigger })))) };
    const was = await page.evaluate(
      ({ runs, checks }) => {
        const was = { commitRuns: window.__PREVIEW__.commitRuns, commitChecks: window.__PREVIEW__.commitChecks };
        Object.assign(window.__PREVIEW__, { commitRuns: runs, commitChecks: checks });
        return was;
      },
      { runs, checks },
    );
    try {
      // Another commit, then the checked-out one again, so its checks are read again.
      await page.locator(".commit-row", { hasNot: page.locator(".ref-pill.current") }).nth(2).click();
      await page.locator(".commit-row", { has: page.locator(".ref-pill.current") }).first().click();
      const details = page.locator(".details .commit-checks");
      await details.getByText("Audio loudness").first().waitFor({ timeout: 10_000 });
      await details.locator(".site-chip", { hasText: "Bitbucket" }).waitFor({ timeout: 5000 });
      // One step failed and one was stopped: both run again, as whole pipelines.
      const again = details.getByRole("button", { name: "Re-run failed and cancelled" });
      expect((await again.getAttribute("title")) === "Run the failed and cancelled pipelines again: Bitbucket can't run a single step again", `Re-run says ${await again.getAttribute("title")}`);
      let found = await github(details);
      expect(found.length === 0, `a Bitbucket commit's checks say ${JSON.stringify(found)}`);
      // Its pipelines as graphs: a parallel block counts its steps.
      await details.getByRole("button", { name: "Open", exact: true }).click();
      const view = page.locator(".checks-view");
      await view.locator(".run-card", { hasText: "Pipeline #41" }).locator(".run-group-count", { hasText: "3 steps" }).waitFor({ timeout: 10_000 });
      await view.getByRole("button", { name: "Open on Bitbucket" }).waitFor({ timeout: 5000 });
      found = await github(view);
      expect(found.length === 0, `a Bitbucket commit's pipelines say ${JSON.stringify(found)}`);
      // Why a step failed: its page is on Bitbucket, and the whole pipeline runs again.
      await view.locator(".run-card-job", { hasText: "Audio loudness" }).click();
      const why = page.locator(".dialog.check-why");
      await why.getByRole("button", { name: "Open on Bitbucket" }).waitFor({ timeout: 5000 });
      await why.getByRole("button", { name: "Run pipeline again" }).waitFor({ timeout: 5000 });
      found = await github(why);
      expect(found.length === 0, `why a Bitbucket step failed says ${JSON.stringify(found)}`);
      await page.keyboard.press("Escape");
      await why.waitFor({ state: "detached", timeout: 5000 });
      await page.keyboard.press("Escape");
      await view.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      await page.evaluate((was) => Object.assign(window.__PREVIEW__, was), was);
    }
  });
}
