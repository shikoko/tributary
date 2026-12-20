// The smoke test: Pull requests and checks: badges, colours, failed and cancelled checks and why, the checks graph, reviews, comments, merging and opening one.
import { execFileSync } from "node:child_process";
import { studioCommitRuns, STUDIO_FORK_REQUEST, STUDIO_FORK_REQUEST_DETAILS, STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS } from "../../demo.mjs";
import { CONTROLS, EXCEPT } from "../../aligned.mjs";
import { describeOffCentre, moving, offCentre as offInPixels, probe } from "../../../e2e/centred.mjs";
import { decodePng } from "../../../e2e/png.mjs";

/** Any "GitHub" in `root`'s text, tooltips, labels or links: none should show for a repository on another site. */
const github = (root) =>
  root.evaluate((element) =>
    [element, ...element.querySelectorAll("*")]
      .flatMap((each) => [...[...each.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent), ...["title", "aria-label", "placeholder", "data-url"].map((name) => each.getAttribute(name) ?? "")])
      .filter((text) => /github/i.test(text)),
  );

/**
 * The pull request badges in `screenshot` off the middle of their branch's label, or whose
 * checks' icon or number is off the middle of the badge: each one's name and the rows of
 * pixels above and below it. Off the middle is more rows on one side than one more than the
 * other (where the room left is odd, it can't be shared evenly). Where the badge is a whole
 * number of screen pixels tall, its number has to be in the same place in every badge too:
 * when it can't be in the middle, a row nearer the bottom (5 rows above it and 4 below at
 * 150%), never nearer the top. `badges` are where each badge, its icon, its number (when it
 * shows) and its label (when it's in one, at full strength) are, in CSS pixels. The badge's
 * colour is taken just inside its top, above the icon; a row is the badge's where most of it
 * is that colour, and the icon's or the number's where, between the row's ends (the corners
 * are round), a pixel differs from it by at least half the most any does. The label's rows
 * are those of its colour in the gap just before the badge.
 */
function badgesOffMiddle(screenshot, badges, scale) {
  const difference = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const found = [];
  for (const { name, box, icon, number, label } of badges) {
    const [left, right] = [Math.floor(box.left * scale), Math.ceil(box.right * scale)];
    const fill = screenshot.at(Math.round(((icon.left + icon.right) / 2) * scale), Math.round((box.top + 1) * scale));
    const rows = [];
    for (let y = Math.floor(box.top * scale) - 2; y < Math.ceil(box.bottom * scale) + 2; y++) {
      const filled = [];
      for (let x = left; x < right; x++) if (difference(screenshot.at(x, y), fill) < 30) filled.push(x);
      if (filled.length >= (right - left) * 0.3) rows.push({ y, first: filled[0], last: filled.at(-1) });
    }
    if (!rows.length) {
      found.push(`${name}: no badge found`);
      continue;
    }
    /** The rows above and below what's drawn between `from` and `to`, in the badge. */
    const around = ({ left: from, right: to }) => {
      const ink = rows.map(({ y, first, last }) => {
        let most = 0;
        for (let x = Math.max(Math.floor(from * scale), first + 1); x < Math.min(Math.ceil(to * scale), last); x++) most = Math.max(most, difference(screenshot.at(x, y), fill));
        return most;
      });
      const full = Math.max(...ink);
      if (full < 90) return null;
      return [ink.findIndex((value) => value >= full / 2), [...ink].reverse().findIndex((value) => value >= full / 2)];
    };
    const iconRows = around(icon);
    if (!iconRows) found.push(`${name}: no icon found`);
    else if (Math.abs(iconRows[0] - iconRows[1]) > 1) found.push(`${name}'s icon: ${iconRows[0]} above, ${iconRows[1]} below (of ${rows.length})`);
    const numberRows = number && around(number);
    if (number && !numberRows) found.push(`${name}: no number found`);
    else if (numberRows) {
      const [above, below] = numberRows;
      const whole = Math.abs((box.bottom - box.top) * scale - Math.round((box.bottom - box.top) * scale)) < 0.01;
      if (Math.abs(above - below) > 1 || (whole && above < below)) found.push(`${name}'s number: ${above} above, ${below} below (of ${rows.length})`);
    }
    if (!label) continue;
    const x = Math.round((box.left - 2) * scale);
    const labelFill = screenshot.at(x, Math.round(((label.top + label.bottom) / 2) * scale));
    const inLabel = (y) => difference(screenshot.at(x, y), labelFill) < 20;
    let [top, bottom] = [rows[0].y, rows.at(-1).y];
    while (inLabel(top - 1)) top--;
    while (inLabel(bottom + 1)) bottom++;
    const [above, under] = [rows[0].y - top, bottom - rows.at(-1).y];
    if (Math.abs(above - under) > 1) found.push(`${name} in its label: ${above} above, ${under} below (of ${bottom - top + 1})`);
  }
  return found;
}

export default async function ({ browserName, page, demos, folder, preview, browser, userAgent, errors, step, restoreSize, accessible, expect, toast, dismissToast, row, openNotebook, openStudio }) {
  await openNotebook();
  await openStudio();

  // A failed check's Why? on its name's baseline (check-why.css): its words are smaller than
  // the name's, so centred on it they were half a pixel to a pixel above it.
  const onNamesLine = async (row, where) => {
    const [name, why] = await row.evaluate((element) =>
      [element.querySelector(".request-check-name, .commit-check-name"), element.querySelector(".check-why-chip .chip-text")].map((holder) => {
        const probe = document.createElement("span");
        probe.style.cssText = "display: inline-block; width: 0; height: 0; vertical-align: baseline";
        (holder.querySelector("span") ?? holder).append(probe);
        const y = probe.getBoundingClientRect().top;
        probe.remove();
        return y;
      }),
    );
    expect(Math.abs(name - why) < 0.01, `${where}: Why? sits ${(name - why).toFixed(2)}px above its check's name's line`);
  };

  await step("shows pull requests on their branches", async () => {
    await page.locator(".pr-badge").first().waitFor({ timeout: 10_000 });
    // On the commit list's labels, the icon for the checks alone (a cross for #14's failed
    // ones), with the number in the badge's name for screen readers. The sidebar has both.
    const label = page.locator(".commit-list .pr-badge.failure", { hasText: "#14" }).first();
    expect(await label.locator(".pr-check-icon").isVisible(), "no icon for the failed checks");
    expect(!(await label.locator(".pr-number").isVisible()), "the number shows on the label");
    expect((await label.getAttribute("aria-label")).includes("#14"), `the badge's name is ${await label.getAttribute("aria-label")}`);
    expect(await page.locator(".sidebar-item .pr-badge.failure .pr-number", { hasText: "#14" }).first().isVisible(), "no number in the sidebar");
  });

  await step("keeps the words in the middle of badges and buttons at 150% and 200% too", async () => {
    // The checks so far are at 100%. At other scales letters round differently: their baseline
    // goes on a whole CSS pixel and a control's edges on the nearest screen pixel, so a control
    // starting half a pixel down had its words a screen pixel low (the sidebar's pull request
    // badges, and the toolbar's buttons and branch). In a page of its own at each scale, in
    // Chromium: WebKit's rounding hasn't been looked at at these scales.
    if (browserName !== "chromium") return;
    for (const scale of [1.5, 2]) {
      const scaled = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: scale, userAgent });
      try {
        await scaled.addInitScript(([pick, pullRequests]) => {
          window.__PREVIEW__ = { pick, pullRequests };
          localStorage.setItem("tributary.fetch.auto", "false");
          localStorage.setItem("tributary.whatsNew.seen", JSON.stringify("999.0.0"));
          localStorage.setItem("tributary.tours.off", "true");
          // Nor the offer to write commit messages with AI (its own smoke step shows it).
          localStorage.setItem("tributary.ai.offered", "true");
        }, [demos.studio, STUDIO_PULL_REQUESTS]);
        await scaled.goto(preview.url);
        await scaled.getByText("Open repository").first().click();
        await scaled.locator(".sidebar-item .pr-badge").first().waitFor({ timeout: 15_000 });
        await scaled.evaluate(() => document.fonts.ready);
        await scaled.waitForFunction(`(${moving})() === 0`, null, { timeout: 3000 }).catch(() => {});
        const measured = await scaled.evaluate(`(${probe})(${JSON.stringify(CONTROLS)}, ${JSON.stringify(EXCEPT)})`);
        expect(measured.some((control) => control.classes === "pr-badge"), "no pull request badge measured");
        const shot = await scaled.screenshot();
        const found = describeOffCentre(offInPixels(shot, measured, { tolerance: 1 }));
        expect(found.length === 0, `at ${scale * 100}%: ${found.slice(0, 6).join("; ")}`);
      } finally {
        await scaled.close();
      }
    }
  });

  await step("keeps pull request badges in the middle of their labels, and their icons and numbers in the middle of them, at 125% to 200%", async () => {
    // At 150%, in the app's window on Windows, the cross on a commit list's label was a screen
    // pixel low in its badge: 6 pixels of the badge above it and 4 below. And the badge sat
    // high in its label, in the commit list and in a commit's details: 4 pixels of the label
    // above it and 6 below (6 and 8 at 200%). Moved down, it left its number behind: 4 pixels
    // of the badge above the number and 5 below, where it had been 5 and 4. A page given its scale by Playwright, as above, is
    // laid out in CSS pixels and rounds otherwise (the cross was in the middle there), so this
    // is a browser of its own at each scale, as a display set to it gives one. With the window's
    // content a pixel lower too: where a badge starts, on an odd or an even screen pixel,
    // decided which way it rounded. The option is Chromium's.
    if (browserName !== "chromium") return;
    for (const scale of [1.25, 1.5, 1.75, 2]) {
      const scaled = await browser.browserType().launch({ args: [`--force-device-scale-factor=${scale}`, "--window-size=1440,860"] });
      try {
        const page = await scaled.newPage({ viewport: null, userAgent });
        await page.addInitScript(([pick, pullRequests]) => {
          window.__PREVIEW__ = { pick, pullRequests };
          localStorage.setItem("tributary.fetch.auto", "false");
          localStorage.setItem("tributary.whatsNew.seen", JSON.stringify("999.0.0"));
          localStorage.setItem("tributary.tours.off", "true");
          localStorage.setItem("tributary.ai.offered", "true");
        }, [demos.studio, STUDIO_PULL_REQUESTS]);
        await page.goto(preview.url);
        await page.getByText("Open repository").first().click();
        await page.locator(".commit-list .pr-badge.success").first().waitFor({ timeout: 15_000 });
        await page.evaluate(() => document.fonts.ready);
        expect((await page.evaluate(() => devicePixelRatio)) === scale, `the page's scale is ${await page.evaluate(() => devicePixelRatio)}, not ${scale}`);
        // The commit with #14's failed checks, so its details show the badge with its number.
        await page.locator(".commit-row", { has: page.locator(".pr-badge.failure") }).first().click();
        await page.locator(".details-refs .pr-badge").first().waitFor({ timeout: 5000 });
        await page.mouse.move(700, 855);
        for (const lower of [0, 1]) {
          await page.evaluate((lower) => {
            const root = document.getElementById("root");
            root.style.marginTop = lower ? `${lower}px` : "";
            root.style.height = lower ? `calc(100% - ${lower}px)` : "";
          }, lower);
          await page.waitForFunction(`(${moving})() === 0`, null, { timeout: 3000 }).catch(() => {});
          const badges = await page.evaluate(() =>
            [...document.querySelectorAll(".commit-list .pr-badge.with-icon, .sidebar-item .pr-badge.with-icon, .details-refs .pr-badge.with-icon")].flatMap((badge) => {
              const box = badge.getBoundingClientRect();
              const icon = badge.querySelector(".pr-check-icon").getBoundingClientRect();
              const digits = badge.querySelector(".pr-number");
              const number = getComputedStyle(digits).display === "none" ? null : digits.getBoundingClientRect();
              if (box.top < 0 || box.bottom > innerHeight || box.right > innerWidth) return [];
              // A label faded with its row has too little colour to tell from the row's.
              const pill = badge.closest(".ref-pill");
              const label = pill && getComputedStyle(pill).opacity === "1" ? pill.getBoundingClientRect() : null;
              const where = badge.closest(".sidebar") ? "the sidebar's" : badge.closest(".details") ? "the details'" : "a label's";
              return [{ name: `${where} ${badge.getAttribute("aria-label")}`, box: { top: box.top, bottom: box.bottom, left: box.left, right: box.right }, icon: { left: icon.left, right: icon.right }, number: number && { left: number.left, right: number.right }, label: label && { top: label.top, bottom: label.bottom } }];
            }),
          );
          const measured = (where) => badges.some((badge) => badge.name.startsWith(where));
          expect(measured("a label's") && measured("the sidebar's") && measured("the details'") && badges.filter((badge) => badge.label).length >= 2, `badges measured: ${badges.map((badge) => `${badge.name}${badge.label ? " (and its label)" : ""}`).join(", ")}`);
          const found = badgesOffMiddle(decodePng(await page.screenshot()), badges, scale);
          expect(found.length === 0, `at ${scale * 100}%${lower ? ", a pixel lower" : ""}: ${found.join("; ")}`);
        }
      } finally {
        await scaled.close();
      }
    }
  });

  await step("shows pull requests' numbers on their labels when asked", async () => {
    const number = page.locator(".commit-list .pr-badge.failure", { hasText: "#14" }).first().locator(".pr-number");
    await page.keyboard.press("Control+,");
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    await settings.locator(".settings-nav").getByText("Commit list").click();
    const toggle = settings.getByRole("switch", { name: "Pull request numbers" });
    await toggle.click();
    await number.waitFor({ state: "visible", timeout: 5000 });
    await toggle.click();
    await number.waitFor({ state: "hidden", timeout: 5000 });
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("lists pull requests and your issues in the sidebar, each section switched off and on, and signs out of Jira", async () => {
    // Your open issues in the repository's tracker (Jira here): the done one isn't listed.
    const tracker = { kind: "jira", site: "https://studio.atlassian.net", keys: ["FEAST"] };
    const issues = {
      all: [
        { key: "FEAST-23", title: "Tavern sign: add the opening hours", status: "In Progress", done: false, url: "https://studio.atlassian.net/browse/FEAST-23" },
        { key: "FEAST-21", title: "Door creak is too loud", status: "To Do", done: false, url: "https://studio.atlassian.net/browse/FEAST-21" },
        { key: "FEAST-9", title: "Barber clips through the chair", status: "Done", done: true, url: "https://studio.atlassian.net/browse/FEAST-9" },
      ],
      mine: ["FEAST-23", "FEAST-21", "FEAST-9"],
      user: "Maya Chen",
    };
    const setTracker = (value) =>
      page.evaluate(
        ([key, value, issues]) => {
          window.__PREVIEW__.issues = issues;
          // As Repository Settings → Issues stores it (repoPrefs.ts).
          localStorage.setItem(key, JSON.stringify(value));
          window.dispatchEvent(new CustomEvent("tributary-repo-setting", { detail: key }));
        },
        [`tributary.issueTracker:${demos.studio}`, value, value ? issues : undefined],
      );
    await setTracker(tracker);
    const sidebar = page.locator(".sidebar");
    const requests = sidebar.locator(".sidebar-request");
    const issueRows = sidebar.locator(".sidebar-issue");
    await requests.first().waitFor({ timeout: 10_000 });
    await issueRows.first().waitFor({ timeout: 10_000 });
    expect((await requests.count()) === STUDIO_PULL_REQUESTS.length, `${await requests.count()} pull requests listed`);
    expect((await issueRows.count()) === 2, `the issues listed: ${await issueRows.allInnerTexts()}`);
    expect((await requests.filter({ hasText: "#14" }).locator(".sidebar-request-state.failure").count()) === 1, "#14's failed checks aren't shown on its icon");
    await accessible("the sidebar's pull requests and issues", page, { within: ".sidebar" });

    // The filter finds them as it finds branches.
    const filter = sidebar.getByLabel("Filter the sidebar");
    await filter.fill("creak");
    await requests.filter({ hasText: "Barber" }).waitFor({ state: "detached", timeout: 5000 });
    expect((await requests.count()) === 1 && (await issueRows.count()) === 1, `filtered: ${await requests.allInnerTexts()} ${await issueRows.allInnerTexts()}`);
    await filter.fill("");

    // A pull request opens in the app.
    await requests.filter({ hasText: "Make the door creak" }).click();
    await page.locator(".request-view", { hasText: "Make the door creak" }).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await page.locator(".request-view").waitFor({ state: "detached", timeout: 5000 });

    // Switched off from the menu by the filter, and on again in Settings, which it opens.
    const sections = page.getByRole("button", { name: "Sidebar sections" });
    await sections.click();
    const item = page.getByRole("menuitemcheckbox", { name: "Pull requests" });
    expect((await item.getAttribute("aria-checked")) === "true", "Pull requests isn't checked in the menu");
    await item.click();
    await requests.first().waitFor({ state: "detached", timeout: 5000 });
    await sections.click();
    await page.getByRole("menuitem", { name: "Sidebar settings…" }).click();
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    const toggle = settings.getByRole("switch", { name: "Pull requests" });
    await toggle.waitFor({ timeout: 5000 });
    expect((await toggle.getAttribute("aria-checked")) === "false", "Settings has Pull requests switched on");
    await toggle.click();
    await requests.first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "detached", timeout: 5000 });

    // Signing out of Jira: when git's credential helper can't forget the key, it stays
    // signed in and says why; once it can, it signs out.
    const why = "git credential reject: the keychain is locked";
    await page.evaluate((why) => (window.__PREVIEW__.issues.signOutFails = why), why);
    await page.getByRole("button", { name: "Repository settings" }).click();
    const repoSettings = page.locator(".dialog", { hasText: "Settings for" });
    await repoSettings.getByRole("tab", { name: "Issues" }).click();
    const signedIn = repoSettings.getByText("Signed in to Jira as Maya Chen");
    await signedIn.waitFor({ timeout: 5000 });
    await repoSettings.getByRole("button", { name: "Sign out" }).click();
    await repoSettings.locator(".settings-action .review-error", { hasText: why }).waitFor({ timeout: 5000 });
    expect(await signedIn.isVisible(), "it says it signed out of Jira, though git still keeps the key");
    await accessible("Repository settings, Issues, with a Jira key git couldn't forget");
    await page.evaluate(() => delete window.__PREVIEW__.issues.signOutFails);
    await repoSettings.getByRole("button", { name: "Sign out" }).click();
    await repoSettings.getByText("Sign in to Jira").waitFor({ timeout: 5000 });
    expect((await repoSettings.locator(".review-error", { hasText: why }).count()) === 0, "what went wrong stays after signing out worked");
    await repoSettings.getByRole("button", { name: "Done" }).click();
    await repoSettings.waitFor({ state: "detached", timeout: 5000 });

    // As it was, for the steps after this one.
    await setTracker(null);
    await issueRows.first().waitFor({ state: "detached", timeout: 5000 });
  });

  await step("colours checks as you pick, and as the theme does again", async () => {
    // A pull request whose checks failed, in the failed checks' colour: the theme's, yours, then the theme's.
    const badge = page.locator(".commit-list .pr-badge.failure").first();
    const fill = () => badge.evaluate((element) => getComputedStyle(element).backgroundColor);
    const theirs = await fill();
    await page.keyboard.press("Control+,");
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    await settings.locator(".settings-nav").getByText("Appearance").click();
    await settings.getByLabel("Failed checks' colour").fill("#cc00ff");
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--check-failure") === "#cc00ff", null, { timeout: 5000 });
    expect((await fill()) === "rgb(204, 0, 255)", `the badge is ${await fill()}, not the colour picked`);
    await settings.locator(".check-colors").scrollIntoViewIfNeeded();
    await accessible("the checks' colours in Settings");
    await settings.getByRole("button", { name: "The theme's", exact: true }).click();
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--check-failure") === "", null, { timeout: 5000 });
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

  await step("shows a pull request's reviews and checks", async () => {
    await page.evaluate((details) => Object.assign(window.__PREVIEW__, { pullRequestDetails: details }), STUDIO_PULL_REQUEST_DETAILS);
    // Pressing the badge opens the pull request, and leaves the selected commit as it was: a
    // press that selected the badge's row could scroll it, and the click would miss the badge.
    const selected = () => page.evaluate(() => document.querySelector(".commit-row.selected")?.id ?? "");
    const before = await selected();
    await page.locator(".pr-badge", { hasText: "#14" }).first().click();
    const view = page.locator(".request-view");
    await view.locator(".request-merge", { hasText: "changes were asked for" }).waitFor({ timeout: 10_000 });
    await view.locator(".request-check.failure", { hasText: "Audio loudness" }).waitFor({ timeout: 5000 });
    await onNamesLine(view.locator(".request-check.failure", { hasText: "Audio loudness" }), "the pull request's checks");
    await view.locator(".request-status-said", { hasText: "diego-ramos asked for changes" }).waitFor({ timeout: 5000 });
    // How they went is said beside the river: what failed first, then the rest of the counts.
    await view.locator(".tributaries-title", { hasText: /^Audio loudness failed$/ }).waitFor({ timeout: 5000 });
    await view.locator(".tributaries-line", { hasText: /^1 of 6 checks failed, 2 still running, 1 skipped$/ }).waitFor({ timeout: 5000 });
    expect((await view.locator(".request-status .site-checks").count()) === 0, "the pull request's checks say how they went above the river as well as beside it");
    // In the smallest window, with the details open, the river's streams don't run under its
    // verdict (it goes under them when there's no room beside them), and the checks under it
    // keep their names.
    const size = page.viewportSize();
    await page.setViewportSize({ width: 900, height: size.height });
    try {
      await page.waitForFunction(() => {
        const streams = document.querySelector(".request-view .tributaries-streams")?.getBoundingClientRect();
        const verdict = document.querySelector(".request-view .tributaries-verdict")?.getBoundingClientRect();
        const name = document.querySelector(".request-view .request-timeline-row .request-check-name")?.getBoundingClientRect();
        return streams && verdict && name && (verdict.top >= streams.bottom || verdict.left >= streams.right) && name.width > 40;
      }, null, { timeout: 5000 });
    } finally {
      await restoreSize(size);
    }
    // The description and comments are Markdown, shown as such.
    await view.locator(".request-comment-text").first().waitFor({ timeout: 5000 });
    await accessible("a pull request");
    // A failed check's name says why it failed, with its page a click away.
    await view.locator(".request-check", { hasText: "Audio loudness" }).getByRole("button").click();
    const why = page.locator(".dialog.check-why");
    await why.getByRole("button", { name: "Open on GitHub" }).click();
    expect((await page.evaluate(() => window.__PREVIEW__.opened)).some((url) => url.endsWith("/actions/runs/7")), "the check's page didn't open");
    await page.keyboard.press("Escape");
    await why.waitFor({ state: "detached", timeout: 5000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    expect((await selected()) === before, `pressing the badge selected ${await selected()}, not ${before}`);
  });

  await step("lists a pull request's files beside it, and opens their changes over it", async () => {
    // Its two commits are origin/main and origin/art/barber-v2, as the preview reads them.
    await page.locator(".pr-badge", { hasText: "#12" }).first().click();
    const view = page.locator(".request-view");
    await view.waitFor({ timeout: 10_000 });
    // The details panel lists what its branch changed since it split from main.
    const panel = page.locator(".details.request-files");
    await panel.locator(".file", { hasText: "DefaultGame.ini" }).waitFor({ timeout: 10_000 });
    const names = (await panel.locator(".file .file-name").allInnerTexts()).sort();
    expect(names.join(", ") === "Barber.uasset, DefaultGame.ini, Innkeeper.uasset", `the pull request's files are ${names.join(", ")}`);
    await accessible("a pull request's files");
    // A file's changes open over the pull request, which stays open under them, with the way back to it.
    await panel.locator(".file", { hasText: "DefaultGame.ini" }).click();
    const diff = page.locator(".diff-view:not(.request-view)");
    await diff.locator(".diff-row.added").first().waitFor({ timeout: 10_000 });
    expect(await diff.locator(".diff-back", { hasText: "#12" }).isVisible(), "the changes have no way back to the pull request");
    expect((await view.count()) === 1, "opening a file closed the pull request");
    // Esc goes back to the pull request, as the way back does; Esc again closes it.
    await page.keyboard.press("Escape");
    await diff.waitFor({ state: "detached", timeout: 5000 });
    expect(await view.isVisible(), "Esc closed the pull request along with its file");
    await panel.locator(".file", { hasText: "DefaultGame.ini" }).click();
    await diff.locator(".diff-back").click();
    await diff.waitFor({ state: "detached", timeout: 5000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
    await panel.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("fetches a pull request's commits from a fork, to list its files", async () => {
    // #21's commit is only on origin, under refs/pull/21/head as GitHub keeps it: its
    // branch is on a fork.
    const git = (...args) => execFileSync("git", ["-C", demos.studio, ...args], { encoding: "utf8" }).trim();
    const origin = git("remote", "get-url", "origin");
    const head = execFileSync("git", ["--git-dir", origin, "rev-parse", "refs/pull/21/head"], { encoding: "utf8" }).trim();
    const here = (id) => {
      try {
        execFileSync("git", ["-C", demos.studio, "cat-file", "-e", `${id}^{commit}`], { stdio: "ignore" });
        return true;
      } catch {
        return false;
      }
    };
    expect(!here(head), "#21's commit is here already");
    const fakes = (list, details) =>
      page.evaluate(([list, details]) => {
        window.__PREVIEW__.pullRequests = list;
        window.__PREVIEW__.pullRequestDetails = { ...window.__PREVIEW__.pullRequestDetails, ...details };
      }, [list, details]);
    // After a fetch, the pull requests are asked for again.
    const refetch = async () => {
      await page.getByRole("button", { name: "Fetch", exact: true }).click();
      await page.locator(".toast", { hasText: "Fetched from" }).waitFor({ timeout: 10_000 });
      await dismissToast();
    };
    await fakes([...STUDIO_PULL_REQUESTS, STUDIO_FORK_REQUEST], { 21: { ...STUDIO_FORK_REQUEST_DETAILS, headSha: head } });
    try {
      await refetch();
      await page.locator(".sidebar .sidebar-request", { hasText: "Lanterns" }).click();
      const panel = page.locator(".details.request-files");
      const missing = panel.locator(".request-files-missing");
      await missing.waitFor({ timeout: 10_000 });
      await accessible("a pull request's files before its commits are fetched");
      await missing.getByRole("button", { name: "Fetch its commits" }).click();
      const said = await toast();
      expect(said.includes("Fetched #21 from origin"), `the fetch said: ${said}`);
      await panel.locator(".file", { hasText: "Lantern.cpp" }).waitFor({ timeout: 10_000 });
      const names = (await panel.locator(".file .file-name").allInnerTexts()).sort();
      expect(names.join(", ") === "DefaultGame.ini, Lantern.cpp", `#21's files are ${names.join(", ")}`);
      // Kept under Tributary's own refs: it's on no branch here.
      expect(git("for-each-ref", "--format=%(objectname)", "refs/tributary/requests/") === head, "#21's commits aren't kept");
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "detached", timeout: 5000 });
      await dismissToast();
    } finally {
      // As it was, for the steps after this one.
      await page.keyboard.press("Escape");
      await fakes(STUDIO_PULL_REQUESTS, {});
      await refetch();
    }
  });

  await step("shows a pull request's review comments at their lines in its files' changes, and replies there", async () => {
    // #12 has a thread on DefaultGame.ini's line 3 (Lena's comment and Rosa's reply), and here
    // one more, on a line that has changed since.
    const before = await page.evaluate(() => structuredClone(window.__PREVIEW__.conversations[12]));
    await page.evaluate(() =>
      window.__PREVIEW__.conversations[12].comments.push({
        id: "l9",
        author: "diego-ramos",
        body: "Is 0.2 still right here?",
        created: new Date(Date.now() - 4 * 86_400_000).toISOString(),
        review: null,
        path: "Config/DefaultGame.ini",
        line: 2,
        side: "after",
        outdated: true,
        hunk: " ProjectName=Feast of the Forgotten\n+ProjectVersion=0.2",
        thread: "9",
        reply: false,
      }),
    );
    try {
      await page.locator(".pr-badge", { hasText: "#12" }).first().click();
      const panel = page.locator(".details.request-files");
      // Its file says how many comments it has.
      const file = panel.locator(".file", { hasText: "DefaultGame.ini" });
      await file.locator(".file-comments", { hasText: "3" }).waitFor({ timeout: 10_000 });
      await file.click();
      const diff = page.locator(".diff-view:not(.request-view)");
      // The thread is under its line, with a mark beside the line.
      const notes = diff.locator(".diff-notes");
      await notes.locator(".review-thread", { hasText: "version bump" }).waitFor({ timeout: 10_000 });
      expect((await notes.locator(".request-comment").count()) === 2, `${await notes.locator(".request-comment").count()} comments under the line`);
      const marked = diff.locator(".diff-row", { has: page.locator(".diff-note-mark") });
      expect((await marked.count()) === 1 && (await marked.innerText()).includes("ProjectVersion=0.3"), `marked: ${await marked.allInnerTexts()}`);
      // The one on a line that has changed since is above the changes, with the lines it was about.
      const elsewhere = diff.locator(".review-elsewhere");
      await elsewhere.getByText("On an older version of this file").waitFor({ timeout: 5000 });
      expect(await elsewhere.locator(".request-hunk", { hasText: "ProjectVersion=0.2" }).isVisible(), "the older version's lines aren't quoted");
      await accessible("review comments at their lines");
      // The mark hides the thread, and shows it again.
      const mark = diff.locator(".diff-note-mark");
      await mark.click();
      await notes.first().waitFor({ state: "detached", timeout: 5000 });
      expect((await mark.getAttribute("aria-expanded")) === "false", "the mark doesn't say the thread is hidden");
      await mark.click();
      await notes.locator(".review-thread").first().waitFor({ timeout: 5000 });
      // A reply goes into the thread, under the line.
      await notes.getByRole("button", { name: "Reply" }).click();
      await notes.getByLabel("Your reply").fill("Bumped on purpose: it's in the patch notes.");
      await notes.locator(".comment-box").getByRole("button", { name: "Reply" }).click();
      await notes.locator(".request-comment", { hasText: "Bumped on purpose" }).waitFor({ timeout: 10_000 });
      await dismissToast();
      await page.keyboard.press("Escape");
      await diff.waitFor({ state: "detached", timeout: 5000 });
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      // As it was, for the steps after this one.
      await page.evaluate((conversation) => (window.__PREVIEW__.conversations[12] = conversation), before);
    }
  });

  await step("shows an open pull request from its branch's commit", async () => {
    // The commit at the tip of fix/door: its pull request, saying where it stands as its view
    // does, with its title, who opened it and Show, under a heading with the site's chip, and
    // its checks under it, built the same way.
    await page.locator(".commit-row", { has: page.locator(".pr-badge", { hasText: "#14" }) }).first().click();
    const card = page.locator(".details .commit-request", { hasText: "#14" });
    await card.locator(".commit-request-standing", { hasText: "Can't be merged yet: changes were asked for" }).waitFor({ timeout: 5000 });
    expect(await card.evaluate((item) => item.classList.contains("bad")), "a pull request that can't be merged isn't shown in red");
    await card.locator(".commit-request-name", { hasText: "Make the door creak · theo-park" }).waitFor({ timeout: 5000 });
    await page.locator(".details .commit-requests h3", { hasText: "Pull request" }).waitFor({ timeout: 5000 });
    await page.locator(".details .commit-requests .site-chip", { hasText: "GitHub" }).waitFor({ timeout: 5000 });
    // Its checks, built the same way, with a pip for each.
    const headline = page.locator(".details .commit-checks-headline");
    await headline.filter({ hasText: /^\d+ of \d+ checks failed$/ }).waitFor({ timeout: 5000 });
    const total = Number((await headline.textContent()).match(/of (\d+)/)[1]);
    expect((await page.locator(".details .check-pips > span").count()) === total, `not a pip for each of the ${total} checks`);
    expect((await page.locator(".details .mentioned-issue", { hasText: "#14" }).count()) === 0, "the pull request is listed with the issues too");
    // With no label under the pointer, no lane is lit: the graph's nodes are at full strength.
    await page.waitForFunction(() => !document.querySelector(".commit-list.lane-lit"), null, { timeout: 2000 }).catch(async () => {
      const under = await page.evaluate(() => [...document.querySelectorAll(":hover")].map((element) => element.className).filter(Boolean).slice(-2).join(" > "));
      throw new Error(`a lane is lit with the pointer on ${under}`);
    });
    await accessible("an open pull request in a commit's details");
    await card.getByRole("button", { name: "Show" }).click();
    const view = page.locator(".request-view");
    await view.locator(".request-merge", { hasText: "changes were asked for" }).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("makes way for the history when searching from a pull request, with the kind menu as wide as its choice", async () => {
    await page.locator(".commit-row", { has: page.locator(".pr-badge", { hasText: "#14" }) }).first().click();
    await page.locator(".details .commit-request", { hasText: "#14" }).getByRole("button", { name: "Show" }).click();
    const view = page.locator(".request-view");
    await view.waitFor({ timeout: 10_000 });
    await page.keyboard.press("Control+f");
    await page.keyboard.type("creak");
    await view.waitFor({ state: "detached", timeout: 5000 });
    await page.locator(".commit-row", { hasText: "Make the door creak" }).first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    // The menu of kinds is as wide as the one chosen: narrower for Code than for Everything.
    const menu = page.getByLabel("Search in");
    const width = async () => (await menu.boundingBox()).width;
    const everything = await width();
    await menu.selectOption("code");
    const code = await width();
    await menu.selectOption("everything");
    expect(code < everything - 20 && Math.abs((await width()) - everything) < 1, `the menu is ${everything}px for Everything and ${code}px for Code`);
    // Not cut short: the chosen kind's name fits.
    expect(await menu.evaluate((element) => element.scrollWidth <= element.clientWidth), "the kind's name is cut short");
    await page.keyboard.press("Escape");
  });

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

  await step("opens a pull request from a branch's menu", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.studio, ...args], { encoding: "utf8" }).trim();
    // On a commit with no other labels, so its label shows (not folded into "+N").
    git("branch", "smoke/lights", git("log", "-1", "--format=%H", "--grep=Seat guests by the fire", "--all"));
    git("push", "-q", "origin", "smoke/lights");
    await page.evaluate(() => Object.assign(window.__PREVIEW__, { newRequest: { commits: [{ summary: "Warmer lights in the tavern", body: "Candles flicker now." }] } }));
    await page.keyboard.press("F5");
    await page.locator(".ref-pill", { hasText: "smoke/lights" }).first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Create pull request…" }).click();
    const dialog = page.locator(".request-dialog");
    const title = dialog.getByLabel("Title");
    await title.waitFor({ timeout: 10_000 });
    expect((await title.inputValue()) === "Warmer lights in the tavern", "the title wasn't suggested from the commit");
    await dialog.getByLabel("Draft: not ready for review yet").check();
    await dialog.getByRole("button", { name: "Open pull request" }).click();
    await page.locator(".toast", { hasText: "Opened pull request #15" }).waitFor({ timeout: 10_000 });
    const created = await page.evaluate(() => window.__PREVIEW__.created);
    expect(created.branch === "smoke/lights" && created.base === "main" && created.draft && created.body === "Candles flicker now.", JSON.stringify(created));
    await page.locator(".pr-badge", { hasText: "#15" }).first().waitFor({ timeout: 10_000 });
    await page.locator(".toast").getByRole("button", { name: "Show" }).click();
    await page.locator(".request-view", { hasText: "Warmer lights in the tavern" }).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    // As it was, for the steps after this one.
    git("branch", "-D", "smoke/lights");
    git("push", "-q", "origin", "--delete", "smoke/lights");
    await page.evaluate((list) => Object.assign(window.__PREVIEW__, { pullRequests: list }), STUDIO_PULL_REQUESTS);
    await page.keyboard.press("F5");
    await dismissToast();
  });

  await step("reads the commits again for another branch to merge into, keeping what was typed", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.studio, ...args], { encoding: "utf8" }).trim();
    git("branch", "smoke/lantern", git("log", "-1", "--format=%H", "--grep=Seat guests by the fire", "--all"));
    git("push", "-q", "origin", "smoke/lantern");
    // Another branch than the step before's, which the app may still know a pull request for.
    // Into main it brings three commits; into dev, made from main later, only its own.
    const newRequest = {
      bases: ["dev", "main"],
      base: "main",
      commits: [
        { summary: "Light the hearth", body: "" },
        { summary: "Seat guests by the fire", body: "" },
        { summary: "Warmer lights in the tavern", body: "Candles flicker now." },
      ],
      owners: ["@maya", "@theo"],
      into: {
        dev: { commits: [{ summary: "Warmer lights in the tavern", body: "Candles flicker now." }], owners: ["@theo"] },
        main: {
          commits: [
            { summary: "Light the hearth", body: "" },
            { summary: "Seat guests by the fire", body: "" },
            { summary: "Warmer lights in the tavern", body: "Candles flicker now." },
          ],
          owners: ["@maya", "@theo"],
        },
      },
    };
    await page.evaluate((newRequest) => Object.assign(window.__PREVIEW__, { newRequest }), newRequest);
    await page.keyboard.press("F5");
    try {
      await page.locator(".ref-pill", { hasText: "smoke/lantern" }).first().click({ button: "right" });
      await page.locator(".menu-item", { hasText: "Create pull request…" }).click();
      const dialog = page.locator(".request-dialog");
      const title = dialog.getByLabel("Title");
      const body = dialog.locator("textarea.request-body");
      const into = dialog.getByLabel("The branch to merge it into");
      const count = dialog.locator(".request-commits");
      // The owners of the files it changes ticked to ask for a review.
      const asked = async () => (await dialog.locator(".request-owners label:has(input:checked)").allInnerTexts()).join(" ");
      await title.waitFor({ timeout: 10_000 });
      const intoMain = "- Light the hearth\n- Seat guests by the fire\n- Warmer lights in the tavern";
      expect((await title.inputValue()) === "Lantern" && (await body.inputValue()) === intoMain, `into main: "${await title.inputValue()}", "${await body.inputValue()}"`);
      expect((await count.innerText()) === "3 commits" && (await asked()) === "@maya @theo", `into main: ${await count.innerText()}, asks ${await asked()}`);

      // Into dev, all of it follows: nothing was changed yet.
      await into.selectOption("dev");
      await count.filter({ hasText: "1 commit" }).waitFor({ timeout: 5000 });
      expect((await title.inputValue()) === "Warmer lights in the tavern" && (await body.inputValue()) === "Candles flicker now.", `into dev: "${await title.inputValue()}", "${await body.inputValue()}"`);
      expect((await asked()) === "@theo" && (await dialog.getByLabel("@maya", { exact: true }).count()) === 0, `into dev asks ${await asked()}`);

      // A title typed in stays, back into main and again into dev; the description still follows.
      await title.fill("A warmer tavern");
      await into.selectOption("main");
      await count.filter({ hasText: "3 commits" }).waitFor({ timeout: 5000 });
      expect((await title.inputValue()) === "A warmer tavern" && (await body.inputValue()) === intoMain, `back into main: "${await title.inputValue()}", "${await body.inputValue()}"`);
      await into.selectOption("dev");
      await count.filter({ hasText: "1 commit" }).waitFor({ timeout: 5000 });
      await dialog.getByRole("button", { name: "Open pull request" }).click();
      await page.locator(".toast", { hasText: "Opened pull request #15" }).waitFor({ timeout: 10_000 });
      const created = await page.evaluate(() => window.__PREVIEW__.created);
      expect(
        created.base === "dev" && created.title === "A warmer tavern" && created.body === "Candles flicker now." && created.reviewers.join(" ") === "@theo",
        JSON.stringify(created),
      );
    } finally {
      // As it was, for the steps after this one.
      git("branch", "-D", "smoke/lantern");
      git("push", "-q", "origin", "--delete", "smoke/lantern");
      await page.evaluate((list) => {
        Object.assign(window.__PREVIEW__, { pullRequests: list });
        delete window.__PREVIEW__.newRequest;
      }, STUDIO_PULL_REQUESTS);
      await page.keyboard.press("F5");
      await dismissToast();
    }
  });

  if (demos.assets) {
    await step("clones a repository without its Git LFS files", async () => {
      await page.evaluate((pick) => Object.assign(window.__PREVIEW__, { pick }), folder);
      await page.getByRole("button", { name: "New tab" }).click();
      await page.getByRole("button", { name: "Clone…" }).click();
      await page.getByPlaceholder(/github\.com/).fill(demos.assets);
      await page.getByRole("button", { name: "Choose…" }).click();
      await page.getByRole("button", { name: /Options for big repositories/ }).click();
      await page.getByLabel("Download Git LFS files later").check();
      await page.getByRole("button", { name: "Clone", exact: true }).click();
      await row("Add the main theme").waitFor({ timeout: 20_000 });
      const banner = page.locator(".notice-banner");
      await banner.waitFor({ timeout: 10_000 });
      const text = await banner.innerText();
      expect(/3 files stored with Git LFS haven't been downloaded/.test(text), `banner "${text}"`);
    });

    await step("downloads the Git LFS files", async () => {
      await page.getByRole("button", { name: "Download them" }).click();
      const text = await toast();
      expect(text.includes("Downloaded 3 files"), `toast "${text}"`);
      await page.locator(".notice-banner").waitFor({ state: "detached", timeout: 10_000 });
      await dismissToast();
    });

    await step("chooses which folders' Git LFS files to download", async () => {
      await page.getByRole("button", { name: "Repository settings" }).click();
      const dialog = page.locator(".dialog", { hasText: "Settings for" });
      await dialog.getByRole("tab", { name: "Git LFS" }).click();
      await dialog.getByLabel("Download Git LFS files").selectOption("only");
      await dialog.getByRole("button", { name: /^Add Concept/ }).click();
      await page.locator(".toast", { hasText: "Git LFS files are downloaded only from Concept" }).waitFor({ timeout: 10_000 });
      await dialog.locator(".name-chip", { hasText: "Concept" }).waitFor({ timeout: 10_000 });
      await dismissToast();
      await dialog.getByLabel("Download Git LFS files").selectOption("all");
      await page.locator(".toast", { hasText: "from every folder again" }).waitFor({ timeout: 10_000 });
      await dismissToast();
      await dialog.getByRole("button", { name: "Done" }).click();
      await dialog.waitFor({ state: "detached", timeout: 5000 });
    });
  }
}
