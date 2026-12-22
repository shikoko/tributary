// The smoke test: what's loaded again when the watcher says the repository changed, by
// Tributary or outside it (a part of changes.mjs). The preview has no watcher: the steps say
// what it would, and when.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function ({ page, demos, step, expect, dismissToast, reportChange }) {
  const file = page.locator(".details .file", { hasText: "package.json" });
  const edited = join(demos.notebook, "package.json");
  const before = readFileSync(edited, "utf8");
  /** How many times the whole repository is loaded while `run` runs. */
  const loads = async (run) => {
    let count = 0;
    const counted = (request) => {
      if (request.url().endsWith("/__preview/invoke") && request.postData()?.includes('"command":"open_repository"')) count++;
    };
    page.on("request", counted);
    await run();
    page.off("request", counted);
    return count;
  };

  /** When git next writes the index: the first time, as Tributary refreshing it after isn't reported. */
  const indexWritten = () =>
    new Promise((resolve) => {
      const watcher = watch(join(demos.notebook, ".git"), (_, name) => {
        if (name !== "index") return;
        watcher.close();
        resolve(Math.floor(statSync(join(demos.notebook, ".git", "index")).mtimeMs));
      });
    });

  await step("doesn't load the whole repository again for a file it staged itself", async () => {
    await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
    const [staged, unstaged] = [0, 1].map((n) => page.locator(".details section.files").nth(n).locator(".file", { hasText: "README.md" }));
    for (const [name, from, to] of [
      ["Stage", unstaged, staged],
      ["Unstage", staged, unstaged],
    ]) {
      await from.hover();
      // The files written again as they were by the steps before, so there's nothing to refresh.
      execFileSync("git", ["-C", demos.notebook, "status", "--porcelain"]);
      const count = await loads(async () => {
        const written = indexWritten();
        await from.getByRole("button", { name: `${name} README.md`, exact: true }).click();
        await to.waitFor({ timeout: 10_000 });
        await reportChange(demos.notebook, { files: await written });
        await page.waitForTimeout(700);
      });
      expect(count === 0, `after ${name}, the whole repository was loaded ${count} times`);
      await dismissToast();
    }
  });

  await step("shows a file changed outside while it was loading, once that's done", async () => {
    // Loading takes a second longer, and the file changes after the changes were read.
    const slowly = async (route) => {
      if (!route.request().postData()?.includes('"command":"open_repository"')) return route.fallback();
      const response = await route.fetch();
      await new Promise((done) => setTimeout(done, 1000));
      return route.fulfill({ response });
    };
    await page.route("**/__preview/invoke", slowly);
    try {
      expect((await file.count()) === 0, "package.json is changed already");
      const count = await loads(async () => {
        const read = page.waitForRequest((request) => Boolean(request.postData()?.includes('"command":"open_repository"')));
        await page.keyboard.press("F5");
        await read;
        await page.waitForTimeout(500);
        writeFileSync(edited, `${before}\n`);
        await reportChange(demos.notebook, { files: Date.now() });
        await file.waitFor({ timeout: 10_000 });
        await page.waitForTimeout(700);
      });
      expect(count === 2, `loaded ${count} times, not once for F5 and once for the file`);
    } finally {
      await page.unroute("**/__preview/invoke", slowly);
    }
  });

  await step("shows a change made outside while a dialog was open, once it's closed", async () => {
    await page.keyboard.press("ControlOrMeta+g");
    const dialog = page.locator(".dialog", { hasText: "Go to commit" });
    await dialog.waitFor({ timeout: 5000 });
    writeFileSync(edited, before);
    await reportChange(demos.notebook, { files: Date.now() });
    await page.waitForTimeout(700);
    expect((await file.count()) === 1, "the repository was loaded again behind the dialog");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    await file.waitFor({ state: "detached", timeout: 10_000 });
  });
}
