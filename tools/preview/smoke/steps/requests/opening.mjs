// The smoke test's pull request steps, continued: opening a pull request from a branch's menu, and reading the commits again for another branch to merge into.
import { execFileSync } from "node:child_process";
import { STUDIO_PULL_REQUESTS } from "../../../demo.mjs";

/** Runs last in `requests.mjs`, on the same window and demos. */
export default async function ({ page, demos, folder, step, expect, toast, dismissToast, row }) {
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
