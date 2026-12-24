// The smoke test's remote steps, continued: a fetch asked for while the background one is still running.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Runs after `remote.mjs`'s first steps, on the same window and demos. */
export default async function ({ page, demos, folder, step, expect, dismissToast }) {
  await step("shows a fetch as running while it waits for the background one, cancelled or not, and neither fails", async () => {
    const at = (repository, ...args) => execFileSync("git", ["-C", repository, ...args], { encoding: "utf8" }).trim();
    const git = (...args) => at(demos.notebook, ...args);
    const origin = git("remote", "get-url", "origin");
    const [asked, answer, server] = ["asked", "answer", "slow-server.sh"].map((name) => join(folder, `turns-${name}`));
    // A branch that has moved on origin, which two fetches at once would both want to move here.
    at(origin, "branch", "-q", "-f", "turns", "main~1");
    git("fetch", "-q", "origin");
    at(origin, "branch", "-q", "-f", "turns", "main");
    // origin answers once it's told to.
    writeFileSync(server, `#!/bin/sh\ntouch '${asked}'\nuntil [ -e '${answer}' ]; do sleep 0.1; done\nexec git-upload-pack "$@"\n`);
    chmodSync(server, 0o755);
    git("config", "remote.origin.uploadpack", server);
    const button = page.getByRole("button", { name: "Fetch", exact: true });
    const strip = page.locator(".progress-strip", { hasText: "Fetching…" });
    try {
      // The fetch every few minutes, which is off in this test, started as the app starts it.
      const background = page.evaluate(async (path) => {
        const response = await fetch("/__preview/invoke", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-tributary-preview": "1" },
          body: JSON.stringify({ command: "run_action", args: { path, action: { kind: "fetch", background: true } } }),
        });
        return response.json();
      }, demos.notebook);
      for (let tries = 0; tries < 100 && !existsSync(asked); tries++) await page.waitForTimeout(100);
      expect(existsSync(asked), "the background fetch didn't start");

      // Asked for now, it looks like any fetch: the button pulses, and the bar shows with Cancel.
      await button.click();
      await strip.getByRole("progressbar", { name: "Fetching" }).waitFor({ timeout: 5000 });
      await button.locator(".pulse").waitFor({ timeout: 2000 });
      await strip.getByRole("button", { name: "Cancel" }).click();
      await page.locator(".toast", { hasText: "Cancelled" }).waitFor({ timeout: 10_000 });
      await strip.waitFor({ state: "detached", timeout: 5000 });
      await dismissToast();

      // Asked for again, and left to wait: both go through.
      await button.click();
      await strip.waitFor({ timeout: 5000 });
      writeFileSync(answer, "");
      await page.locator(".toast", { hasText: "Fetched from origin" }).waitFor({ timeout: 20_000 });
      const { ok } = await background;
      expect(ok?.message === "Fetched from origin", `the background fetch ended with ${JSON.stringify(await background)}`);
      expect(git("rev-parse", "origin/turns") === at(origin, "rev-parse", "main"), "origin/turns isn't where origin has it");
      expect((await page.locator(".error-explained, .error-banner").count()) === 0, "a fetch showed an error");
      await dismissToast();
    } finally {
      // As it was, for the steps after.
      writeFileSync(answer, "");
      git("config", "--unset", "remote.origin.uploadpack");
      at(origin, "branch", "-q", "-D", "turns");
      git("update-ref", "-d", "refs/remotes/origin/turns");
      for (const file of [asked, answer, server]) rmSync(file, { force: true });
      await page.keyboard.press("F5");
      await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
    }
  });
}
