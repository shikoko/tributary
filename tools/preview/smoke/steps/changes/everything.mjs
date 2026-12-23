// The smoke test: staging and unstaging everything from the uncommitted changes' menu and the
// command palette, which offer each only while it has something to do (a part of changes.mjs).
import { execFileSync } from "node:child_process";

export default async function ({ page, demos, step, accessible, expect, dismissToast }) {
  await step("offers to stage everything only while something isn't staged, and to unstage it only while something is", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" });
    const [STAGE, UNSTAGE] = ["Stage all changes", "Unstage all changes"];
    const row = page.locator(".commit-row", { has: page.locator(".summary.wip") });
    const menu = page.getByRole("menu");
    const item = (name) => menu.getByRole("menuitem", { name, exact: true });
    const palette = page.getByRole("dialog", { name: "Commands" });
    /** Waits for a list in the panel, Staged or Unstaged, to have this many files. */
    const has = (list, count) => page.locator(".details .files h3", { hasText: new RegExp(`^${list}`) }).locator(".hint", { hasText: new RegExp(`^${count} file`) }).waitFor({ timeout: 10_000 });
    const isEmpty = (list) => has(list, 0);
    /** The menu and the palette offer `name` and not `other`; then `name` is picked, in the palette or the menu. */
    const offers = async (name, other, from) => {
      await row.click({ button: "right" });
      await item(name).waitFor({ timeout: 5000 });
      expect(await item(name).isEnabled(), `"${name}" is greyed out in the menu`);
      expect(await item(other).isDisabled(), `the menu offers "${other}" with nothing to do`);
      await accessible(`the uncommitted changes' menu, without ${other}`);
      if (from === "menu") return item(name).click();
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached", timeout: 5000 });
      await page.keyboard.press("Control+k");
      await palette.locator("input").fill("stage all changes");
      const found = palette.locator("li", { hasText: name });
      await found.waitFor({ timeout: 5000 });
      const names = (await palette.locator("li").allInnerTexts()).filter((text) => /stage all changes/i.test(text)).map((text) => text.split("\n")[0]);
      expect(names.join(", ") === name, `the palette offers ${names.join(", ")}`);
      await found.click();
    };
    // What the steps before left staged, put back after.
    const before = git("status", "--short");
    const index = git("write-tree").trim();
    const staged = git("diff", "--cached", "--name-only").split("\n").filter(Boolean).length;
    git("reset", "--quiet");
    try {
      await page.keyboard.press("F5");
      await row.click();
      await isEmpty("Staged");
      await offers(STAGE, UNSTAGE, "menu");
      await isEmpty("Unstaged");
      await dismissToast();
      await offers(UNSTAGE, STAGE, "palette");
      await isEmpty("Staged");
      await offers(STAGE, UNSTAGE, "palette");
      await isEmpty("Unstaged");
      await offers(UNSTAGE, STAGE, "menu");
      await isEmpty("Staged");
      await dismissToast();
    } finally {
      git("read-tree", index);
    }
    expect(git("status", "--short") === before, `it was left as:\n${git("status", "--short")}`);
    await page.keyboard.press("F5");
    await has("Staged", staged);
  });
}
