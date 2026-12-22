// The smoke test's pull request steps, continued: the Checks heading's site label on each site, commenting, approving and merging, and pull requests on Codeberg and Bitbucket.
import { STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS } from "../../../demo.mjs";
import { github } from "./kit.mjs";

/** Runs after `requests/reviews.mjs`, on the same window and demos. */
export default async function ({ browserName, page, step, accessible, expect, dismissToast, row }) {
  await step("lines up Checks with its site's label, which opens the checks on the site by mouse or keyboard, on each site", async () => {
    // The middle of an element's capitals: its baseline, less half their height.
    const capitalsMiddle = (locator) =>
      locator.evaluate((element) => {
        const probe = document.createElement("span");
        probe.style.cssText = "display: inline-block; width: 0; height: 0; vertical-align: baseline";
        element.append(probe);
        const baseline = probe.getBoundingClientRect().top;
        probe.style.height = "1cap";
        const cap = probe.getBoundingClientRect().height;
        probe.remove();
        return baseline - cap / 2;
      });
    const opened = () => page.evaluate(() => window.__PREVIEW__.opened.slice());
    await page.locator(".pr-badge", { hasText: "#12" }).first().click();
    const view = page.locator(".request-view");
    const head = view.locator(".request-checks-head");
    const chip = head.locator("button.site-chip", { hasText: "GitHub" });
    await chip.waitFor({ timeout: 10_000 });
    // "Checks" and the chip's words share a middle: placed by the font's line box, "Checks"
    // sat 0.8px higher here, and two screen pixels higher on Windows.
    const [title, words] = [await capitalsMiddle(head.locator(".request-checks-title")), await capitalsMiddle(chip.locator(".chip-text"))];
    expect(Math.abs(title - words) < 0.5, `"Checks" is ${(words - title).toFixed(2)}px above the middle of its site's label`);
    // It says where it goes, to screen readers too, and the Open button is still there.
    const url = "https://github.com/example/feast/pull/12/checks";
    expect((await chip.getAttribute("title")) === "Open the checks on GitHub", `its tooltip says "${await chip.getAttribute("title")}"`);
    expect((await chip.getAttribute("aria-label")) === "Open the checks on GitHub", `its name is "${await chip.getAttribute("aria-label")}"`);
    expect((await chip.getAttribute("data-url")) === url, `it opens ${await chip.getAttribute("data-url")}`);
    expect(await head.getByRole("button", { name: "Open", exact: true }).isVisible(), "the Open button is gone");
    // The arrow shows on hover, as the chip lights up like Open.
    const arrow = chip.locator(".site-chip-arrow");
    const background = () => chip.evaluate((element) => getComputedStyle(element).backgroundColor);
    const resting = await background();
    expect(!(await arrow.isVisible()), "the arrow shows before the chip is hovered");
    await chip.hover();
    await arrow.waitFor({ timeout: 2000 });
    expect((await background()) !== resting, "the chip doesn't light up on hover");
    const before = (await opened()).length;
    await chip.click();
    expect((await opened()).slice(before).join() === url, `clicking it opened ${(await opened()).slice(before).join() || "nothing"}`);
    // By keyboard: focused with Tab, the arrow shows, and Enter opens it. (Tab reaches buttons
    // in WebKit only with the Mac's keyboard navigation on, so there it's focused directly.)
    await page.mouse.move(5, 5);
    await chip.focus();
    if (browserName === "chromium") {
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      expect(await chip.evaluate((element) => element === document.activeElement && element.matches(":focus-visible")), "Tab doesn't reach the chip");
      expect(await arrow.isVisible(), "the arrow doesn't show when the chip has the keyboard's focus");
    }
    await page.keyboard.press("Enter");
    expect((await opened()).slice(before).join() === `${url},${url}`, `Enter opened ${(await opened()).slice(before + 1).join() || "nothing"}`);
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});

    // The same on each site, to its own page for them.
    const sites = [
      { forge: "gitlab", site: "GitLab", page: "https://gitlab.com/example/feast/-/merge_requests/12", checks: "https://gitlab.com/example/feast/-/merge_requests/12/pipelines" },
      { forge: "bitbucket", site: "Bitbucket", page: "https://bitbucket.org/northwind/feast/pull-requests/12", checks: "https://bitbucket.org/northwind/feast/pull-requests/12" },
      { forge: "forgejo", site: "Codeberg", page: "https://codeberg.org/example/feast/pulls/12", checks: "https://codeberg.org/example/feast/pulls/12" },
    ];
    try {
      for (const { forge, site, page: address, checks } of sites) {
        const on = (pr) => (pr.number === 12 ? { ...pr, forge, url: address } : pr);
        await page.evaluate(({ list, details }) => Object.assign(window.__PREVIEW__, { pullRequests: list, pullRequestDetails: details }), { list: STUDIO_PULL_REQUESTS.map(on), details: { 12: on(STUDIO_PULL_REQUEST_DETAILS[12]) } });
        await page.keyboard.press("F5");
        await page.locator(".pr-badge", { hasText: /[#!]12\b/ }).first().click();
        const there = view.locator(".request-checks-head button.site-chip", { hasText: site });
        await there.waitFor({ timeout: 10_000 });
        expect((await there.getAttribute("data-url")) === checks, `${site}'s chip opens ${await there.getAttribute("data-url")}`);
        expect((await there.getAttribute("title")) === `Open the checks on ${site}`, `${site}'s chip says "${await there.getAttribute("title")}"`);
        const was = (await opened()).length;
        await there.click();
        expect((await opened()).slice(was).join() === checks, `${site}'s chip opened ${(await opened()).slice(was).join() || "nothing"}`);
        await page.keyboard.press("Escape");
        await view.waitFor({ state: "detached", timeout: 5000 });
      }
    } finally {
      // As it was, for the steps after this one.
      await page.evaluate(({ list, details }) => Object.assign(window.__PREVIEW__, { pullRequests: list, pullRequestDetails: details }), { list: STUDIO_PULL_REQUESTS, details: STUDIO_PULL_REQUEST_DETAILS });
      await page.keyboard.press("F5");
      await page.locator(".pr-badge", { hasText: "#12" }).first().waitFor({ timeout: 10_000 });
    }
  });

  await step("opens a commit's checks on the site from the label beside its Checks heading", async () => {
    await row("Add a tavern chair").click();
    const chip = page.locator(".details .commit-checks button.site-chip", { hasText: "GitHub" });
    await chip.waitFor({ timeout: 10_000 });
    const url = await page.evaluate(() => window.__PREVIEW__.commitChecks.url);
    expect((await chip.getAttribute("data-url")) === url, `it opens ${await chip.getAttribute("data-url")}, not ${url}`);
    expect((await chip.getAttribute("title")) === "Open the checks on GitHub", `its tooltip says "${await chip.getAttribute("title")}"`);
    const was = (await page.evaluate(() => window.__PREVIEW__.opened.slice())).length;
    await chip.click();
    const now = await page.evaluate(() => window.__PREVIEW__.opened.slice());
    expect(now.slice(was).join() === url, `clicking it opened ${now.slice(was).join() || "nothing"}`);
    await page.mouse.move(5, 5);
  });

  await step("comments on, approves and merges a pull request", async () => {
    await page.locator(".pr-badge", { hasText: "#12" }).first().click();
    const view = page.locator(".request-view");
    await view.locator(".request-comment", { hasText: "the build script reads it" }).waitFor({ timeout: 10_000 });
    await view.locator(".request-reply").first().click();
    await view.locator(".comment-box textarea").first().fill("Thanks!");
    await view.locator(".comment-box button", { hasText: "Reply" }).click();
    await view.locator(".request-comment.reply", { hasText: "Thanks!" }).waitFor({ timeout: 5000 });
    // The reply is done once it says so.
    await page.locator(".toast", { hasText: "Replied" }).waitFor({ timeout: 5000 });
    await view.locator(".request-toolbar").getByRole("button", { name: "Review", exact: true }).click();
    await view.locator(".review-box button", { hasText: "Approve" }).click();
    await page.locator(".toast", { hasText: "Approved #12" }).waitFor({ timeout: 5000 });
    await view.locator(".request-status button", { hasText: "Merge…" }).click();
    await page.locator(".dialog button.primary-button", { hasText: "Squash and merge" }).click();
    await page.locator(".toast", { hasText: "Merged #12" }).waitFor({ timeout: 5000 });
    const merged = await page.evaluate(() => window.__PREVIEW__.merged);
    expect(merged?.method === "squash" && merged.deleteBranch, JSON.stringify(merged));
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("shows a pull request on Codeberg, with what it can do there, and merges it with Codeberg's own summary", async () => {
    const onCodeberg = (pr) => ({ ...pr, forge: "forgejo", url: pr.url.replace("https://github.com/example/feast/pull/", "https://codeberg.org/example/feast/pulls/") });
    await page.evaluate(
      ({ list, details }) => Object.assign(window.__PREVIEW__, { pullRequests: list, pullRequestDetails: details }),
      { list: STUDIO_PULL_REQUESTS.map(onCodeberg), details: { 12: onCodeberg(STUDIO_PULL_REQUEST_DETAILS[12]) } },
    );
    await page.keyboard.press("F5");
    await page.locator(".pr-badge", { hasText: "#12" }).first().click();
    const view = page.locator(".request-view");
    await view.getByRole("button", { name: "Open on Codeberg" }).waitFor({ timeout: 10_000 });
    await view.locator(".request-checks-head .site-chip", { hasText: "Codeberg" }).waitFor({ timeout: 5000 });
    // Merging, reviewing and commenting are here; asking for reviews, drafts and merging by
    // itself are on Codeberg, for now.
    const merge = view.locator(".request-status button", { hasText: "Merge…" });
    await merge.waitFor({ timeout: 5000 });
    expect((await view.locator(".request-caret").count()) === 0, "Codeberg's pull request offers merging by itself");
    expect((await view.getByRole("button", { name: "Ask for review…" }).count()) === 0, "Codeberg's pull request offers asking for reviews");
    await view.locator(".request-toolbar").getByRole("button", { name: "More" }).click();
    expect((await page.locator(".menu-item", { hasText: "Back to draft" }).count()) === 0, "Codeberg's pull request can go back to draft");
    await page.keyboard.press("Escape");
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

  await step("says why a commit's check failed on Codeberg, runs it again, and what an older server can't do", async () => {
    const job = (place, name, state) => ({ name, state, url: `https://codeberg.org/example/feast/actions/runs/7/jobs/${place}`, detail: null, startedAt: null, finishedAt: null, workflow: "Checks", trigger: "on push" });
    const was = await page.evaluate(
      (checks) => {
        const was = { commitChecks: window.__PREVIEW__.commitChecks, checkLog: window.__PREVIEW__.checkLog };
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

  await step("shows a pull request on Bitbucket with its tasks, ticks one off, and asks for a review by name", async () => {
    const pipeline = (check) => ({ ...check, url: check.url?.replace("https://github.com/example/feast/actions/runs/", "https://bitbucket.org/northwind/feast/pipelines/results/") ?? null });
    const onBitbucket = (pr) => ({
      ...pr,
      forge: "bitbucket",
      url: pr.url.replace("https://github.com/example/feast/pull/", "https://bitbucket.org/northwind/feast/pull-requests/"),
      ...(Array.isArray(pr.checks) ? { checks: pr.checks.map(pipeline) } : {}),
    });
    const task = (id, text, done, more = {}) => ({ id, text, done, author: "Rosa Bell", created: `2026-12-0${id}T10:00:00Z`, comment: null, doneBy: done ? "Rosa Bell" : null, ...more });
    const was = await page.evaluate(
      ({ list, details, tasks }) => {
        const was = structuredClone(window.__PREVIEW__.conversations?.[12] ?? null);
        Object.assign(window.__PREVIEW__, { pullRequests: list, pullRequestDetails: details });
        window.__PREVIEW__.conversations = window.__PREVIEW__.conversations ?? {};
        window.__PREVIEW__.conversations[12] = { ...(was ?? { comments: [], you: "maya-chen", canRequestChanges: true }), mergeMethods: ["merge", "squash", "fastForward"], tasks };
        return was;
      },
      {
        list: STUDIO_PULL_REQUESTS.map(onBitbucket),
        details: { 12: onBitbucket(STUDIO_PULL_REQUEST_DETAILS[12]) },
        tasks: [task(1, "Re-export the apron's normal map at 2K", true), task(2, "Update the CHANGELOG\nIf it fixes a bug or adds a feature.", false, { author: "studio-review-bot" }), task(3, "Playtest the tavern scene", false)],
      },
    );
    try {
      await page.keyboard.press("F5");
      await page.locator(".pr-badge", { hasText: "#12" }).first().click();
      const view = page.locator(".request-view");
      await view.getByRole("button", { name: "Open on Bitbucket" }).waitFor({ timeout: 10_000 });
      // Its tasks, under the description as its checklists are: how many are done, and a box to tick each.
      const tasks = view.getByRole("region", { name: "Description" }).getByRole("group", { name: "Tasks" });
      await tasks.getByText("1 of 3 done").waitFor({ timeout: 5000 });
      await tasks.getByText("If it fixes a bug or adds a feature.").waitFor({ timeout: 5000 });
      expect((await tasks.locator(".markdown-task .markdown-box").count()) === 3, "the tasks aren't drawn as the description's checklist");
      expect((await tasks.getByRole("checkbox", { name: "Re-export the apron's normal map at 2K" }).getAttribute("aria-checked")) === "true", "the done task isn't ticked");
      await accessible("a Bitbucket pull request's tasks");
      const playtest = tasks.getByRole("checkbox", { name: "Playtest the tavern scene" });
      await playtest.click();
      await tasks.getByText("2 of 3 done").waitFor({ timeout: 5000 });
      expect((await playtest.getAttribute("aria-checked")) === "true", "the task wasn't ticked off");
      // And unticked again.
      await playtest.click();
      await tasks.getByText("1 of 3 done").waitFor({ timeout: 5000 });
      expect((await playtest.getAttribute("aria-checked")) === "false", "the task wasn't unticked");
      const found = await github(view);
      expect(found.length === 0, `a Bitbucket pull request says ${JSON.stringify(found)}`);
      // Drafts and reviews are here, but merging by itself isn't: Bitbucket has none.
      expect((await view.locator(".request-caret").count()) === 0, "Bitbucket's pull request offers merging by itself");
      await view.locator(".request-toolbar").getByRole("button", { name: "More" }).click();
      await page.locator(".menu-item", { hasText: "Back to draft" }).waitFor({ timeout: 5000 });
      await page.keyboard.press("Escape");
      await view.getByRole("button", { name: "Ask for review…" }).click();
      const who = view.getByLabel("Who to ask");
      expect((await who.getAttribute("placeholder")) === "Names or nicknames, like Maya Chen, theo", `the placeholder is ${await who.getAttribute("placeholder")}`);
      await who.fill("Lena Fischer");
      await view.getByRole("button", { name: "Ask", exact: true }).click();
      await page.locator(".toast", { hasText: "Asked Lena Fischer to review #12" }).waitFor({ timeout: 5000 });
      await page.keyboard.press("Escape");
      await view.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      // As it was, for the steps after this one.
      await page.evaluate(
        ({ list, details, was }) => {
          Object.assign(window.__PREVIEW__, { pullRequests: list, pullRequestDetails: details });
          if (was) window.__PREVIEW__.conversations[12] = was;
          else delete window.__PREVIEW__.conversations[12];
        },
        { list: STUDIO_PULL_REQUESTS, details: STUDIO_PULL_REQUEST_DETAILS, was },
      );
      await page.keyboard.press("F5");
      await dismissToast();
    }
  });
}
