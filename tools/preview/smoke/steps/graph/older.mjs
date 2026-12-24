// A long history in the notebook demo for the steps that need one: its own fits in a screen or two.
import { execFileSync } from "node:child_process";
import { addOlderHistory, OLDER_BRANCH } from "../../../demo/older.mjs";

/** Runs `steps` with 150 older commits in the notebook, on a branch of their own, then takes them away again. */
export async function withOlderHistory({ demos, page, scrollList }, steps) {
  const older = page.locator(".sidebar .sidebar-name", { hasText: /first-version$/ });
  addOlderHistory(demos.notebook, 150);
  try {
    await page.keyboard.press("F5");
    await older.waitFor({ timeout: 15_000 });
    await steps();
  } finally {
    execFileSync("git", ["-C", demos.notebook, "branch", "-D", OLDER_BRANCH]);
    await scrollList("start");
    await page.keyboard.press("F5");
    await older.waitFor({ state: "detached", timeout: 15_000 });
  }
}
