// The smoke test's app steps, continued: remotes, diagnostics, updates in About Tributary, WSL, and the language of its words.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** Runs after `app/identities.mjs`, on the same window and demos. */
export default async function ({ page, demos, step, accessible, expect, toast, dismissToast }) {
  await step("adds, renames and removes a remote", async () => {
    await page.getByRole("button", { name: "Manage remotes" }).click();
    const dialog = page.locator(".dialog", { hasText: "Settings for notebook" });
    await dialog.getByRole("tab", { name: "Remotes", selected: true }).waitFor({ timeout: 10_000 });
    const address = "https://maya:ghp_example@github.com/example/notebook.git";
    await dialog.getByLabel("New remote's name").fill("upstream");
    await dialog.getByLabel("New remote's address").fill(address);
    // Both as typed (a change undoing the one before left Add remote disabled, in WebKit).
    const typed = [await dialog.getByLabel("New remote's name").inputValue(), await dialog.getByLabel("New remote's address").inputValue()];
    expect(typed[0] === "upstream" && typed[1] === address, `the new remote's fields say ${JSON.stringify(typed)}`);
    await dialog.getByRole("button", { name: "Add remote" }).click({ timeout: 10_000 });
    await page.locator(".toast", { hasText: "Added the remote upstream" }).waitFor({ timeout: 10_000 });
    // The token isn't shown.
    await dialog.getByText("https://github.com/example/notebook.git · (with a saved password or token)").waitFor({ timeout: 5000 });
    expect((await dialog.getByText("ghp_example").count()) === 0, "the token is shown");
    await dialog.getByRole("button", { name: "Edit upstream" }).click();
    await dialog.getByLabel("Name", { exact: true }).fill("mirror");
    await dialog.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Renamed the remote upstream to mirror" }).waitFor({ timeout: 10_000 });
    expect(execFileSync("git", ["-C", demos.notebook, "remote"], { encoding: "utf8" }).split("\n").includes("mirror"), "not renamed");
    await dialog.getByRole("button", { name: "Remove mirror" }).click();
    await dialog.getByRole("button", { name: "Remove", exact: true }).click();
    await page.locator(".toast", { hasText: "Removed the remote mirror" }).waitFor({ timeout: 10_000 });
    expect(!execFileSync("git", ["-C", demos.notebook, "remote"], { encoding: "utf8" }).includes("mirror"), "not removed");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    await dismissToast();
  });

  await step("shows diagnostics to copy", async () => {
    await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Copy Diagnostics" }).click();
    const text = page.locator(".diagnostics-text");
    await text.filter({ hasText: "Repository:" }).waitFor({ timeout: 10_000 });
    const shown = await text.innerText();
    expect(shown.includes("Tributary") && shown.includes("Git:"), `diagnostics "${shown.slice(0, 80)}"`);
    await page.locator(".dialog").getByRole("button", { name: "Close", exact: true }).click();
  });

  await step("says when the window was loaded again, until the bar is closed", async () => {
    await page.evaluate(() => sessionStorage.setItem("preview.loadedAgain", ""));
    await page.reload();
    const bar = page.locator(".loaded-again-bar");
    await bar.getByText("The window stopped responding and was loaded again.").waitFor({ timeout: 15_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
    // The one about the submodule comes a moment later, and moves all that's under it.
    await page.locator(".notice-banner", { hasText: "editor-kit" }).waitFor({ timeout: 10_000 });
    // Over the repository, under the toolbar.
    const [toolbar, box, list] = await Promise.all([page.locator(".toolbar").boundingBox(), bar.boundingBox(), page.locator(".commit-row").first().boundingBox()]);
    expect(toolbar.y + toolbar.height <= box.y + 1 && box.y + box.height <= list.y, `the bar is at ${JSON.stringify(box)}, the toolbar at ${JSON.stringify(toolbar)}`);
    await accessible("the bar after the window was loaded again");
    await bar.getByRole("button", { name: "Diagnostics" }).click();
    await page.locator(".diagnostics-text").filter({ hasText: "Repository:" }).waitFor({ timeout: 10_000 });
    await page.locator(".dialog").getByRole("button", { name: "Close", exact: true }).click();
    // Still there, until it's closed.
    await bar.getByRole("button", { name: "Dismiss" }).click();
    await bar.waitFor({ state: "detached", timeout: 5000 });
    // And only after that reload, not the next.
    await page.reload();
    await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
    expect((await bar.count()) === 0, "the bar came back");
  });

  await step("checks for updates in Help → About Tributary", async () => {
    await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "About Tributary" }).click();
    const about = page.locator(".about-window");
    // Opening it checks; the preview has no newer version.
    await about.locator(".about-status.current", { hasText: "You're up to date" }).waitFor({ timeout: 10_000 });
    const auto = about.getByRole("switch", { name: "Check for updates automatically" });
    const before = await auto.getAttribute("aria-checked");
    await auto.click();
    expect((await auto.getAttribute("aria-checked")) !== before, "the automatic check didn't change");
    await auto.click();
    // Betas: off to begin with; turning them on looks again, and they're turned off again.
    const beta = about.getByRole("switch", { name: "Get beta versions" });
    expect((await beta.getAttribute("aria-checked")) === "false", "betas are on to begin with");
    await beta.click();
    expect((await beta.getAttribute("aria-checked")) === "true", "betas didn't turn on");
    await about.locator(".about-status.current").waitFor({ timeout: 10_000 });
    await beta.click();
    await about.getByRole("button", { name: "Check again" }).click();
    await about.locator(".about-status.current").waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await about.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("says how a copy that doesn't update itself gets new versions, in About Tributary", async () => {
    const about = page.locator(".about-window");
    const open = async (by) => {
      await page.evaluate((by) => (window.__PREVIEW__.updatedBy = by), by);
      await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
      await page.locator(".menu-item", { hasText: "About Tributary" }).click();
      await about.waitFor({ timeout: 5000 });
    };
    const close = async () => {
      await page.keyboard.press("Escape");
      await about.waitFor({ state: "detached", timeout: 5000 });
    };
    // Installed from the .rpm, with Tributary's COPR repository on: dnf updates it, so there's
    // nothing to check or switch on.
    await open("dnf");
    await about.locator(".about-status.current", { hasText: "dnf keeps Tributary up to date" }).waitFor({ timeout: 10_000 });
    expect((await about.getByRole("switch").count()) === 0, "About shows its switches to a copy dnf updates");
    expect((await about.getByRole("button", { name: "Check again" }).count()) === 0, "About offers to check a copy dnf updates");
    await close();
    // Without the repository: the command that turns it on, which its button copies.
    await open("dnfWithoutRepository");
    await about.locator(".about-status", { hasText: "Turn on updates" }).waitFor({ timeout: 10_000 });
    const command = await about.locator(".about-command code").innerText();
    expect(command === "sudo dnf copr enable shikoko/tributary", `the command "${command}"`);
    await about.getByRole("button", { name: "Copy the command" }).click();
    await about.getByRole("button", { name: "Copied" }).waitFor({ timeout: 5000 });
    expect((await about.getByRole("switch").count()) === 0, "About shows its switches to a copy without dnf's repository");
    await close();
    // Built from source: the releases page.
    await open("nothing");
    await about.getByRole("button", { name: "Releases page" }).click();
    const opened = await page.evaluate(() => window.__PREVIEW__.opened);
    expect(opened.some((url) => url === "https://github.com/shikoko/tributary/releases"), "the releases page didn't open");
    await close();
    // And as it was: it updates itself.
    await open("itself");
    await about.getByRole("switch", { name: "Check for updates automatically" }).waitFor({ timeout: 10_000 });
    await close();
  });

  await step("points the portable version to a new version's .zip, without downloading it", async () => {
    const zip = "https://github.com/shikoko/tributary/releases/download/v9.8.0/Tributary_9.8.0_x64-portable.zip";
    const about = page.locator(".about-window");
    const checkAgain = async () => {
      await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
      await page.locator(".menu-item", { hasText: "About Tributary" }).click();
      await about.getByRole("button", { name: "Check again" }).click();
    };
    await page.evaluate((portable) => (window.__PREVIEW__.update = { version: "9.8.0", current: "9.7.0", notes: "## Fixes\n- Faster start-up", date: null, portable }), zip);
    await checkAgain();
    await about.locator(".about-status.available", { hasText: "Tributary 9.8.0 is available" }).waitFor({ timeout: 10_000 });
    await accessible("a new version, in the portable version's About Tributary", page, { within: ".about-window" });
    await page.keyboard.press("Escape");
    await about.waitFor({ state: "detached", timeout: 5000 });
    // The message and the tab bar's button both open its window.
    const notice = page.locator(".toast", { hasText: "Tributary 9.8.0 is out" });
    await notice.getByRole("button", { name: "Update" }).click();
    const dialog = page.locator(".dialog", { hasText: "Tributary 9.8.0 is available" });
    await dialog.getByText("The portable version doesn't update itself.").waitFor({ timeout: 5000 });
    await dialog.getByRole("button", { name: "Later" }).click();
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    await page.locator(".update-pill", { hasText: "Update" }).click();
    await dialog.waitFor({ timeout: 5000 });
    await accessible("a new version for the portable version", page, { within: ".dialog" });
    await dialog.getByRole("button", { name: "Download" }).click();
    const { opened, downloaded } = await page.evaluate(() => window.__PREVIEW__);
    expect(opened.includes(zip), `Download opened ${JSON.stringify(opened)}`);
    expect(!downloaded, "the portable version downloaded the setup");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    // And with nothing newer, the button goes.
    await page.evaluate(() => (window.__PREVIEW__.update = null));
    await page.reload();
    await page.locator(".commit-row").first().waitFor({ timeout: 15_000 });
    await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "About Tributary" }).click();
    await about.locator(".about-status.current", { hasText: "You're up to date" }).waitFor({ timeout: 10_000 });
    expect((await page.locator(".update-pill").count()) === 0, "the Update button is there with nothing newer");
    await page.keyboard.press("Escape");
    await about.waitFor({ state: "detached", timeout: 5000 });
  });

  await step("downloads an update, and waits for git before restarting for it", async () => {
    await page.evaluate(() => {
      window.__PREVIEW__.update = { version: "9.9.0", notes: "## Fixes\n- Faster start-up", date: null };
      window.__PREVIEW__.gitBusy = true;
    });
    await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "About Tributary" }).click();
    const about = page.locator(".about-window");
    // It checked a moment ago (the step before), so it's checked again by hand.
    await about.getByRole("button", { name: "Check again" }).click();
    // Found, downloaded in the background, then ready.
    await about.locator(".about-status", { hasText: "Tributary 9.9.0 is ready" }).waitFor({ timeout: 15_000 });
    await page.locator(".update-pill", { hasText: "Restart to update" }).waitFor({ timeout: 5000 });
    await about.getByRole("button", { name: "Restart now" }).click();
    await about.locator(".about-status", { hasText: "Restarting when git is done" }).waitFor({ timeout: 5000 });
    await about.getByRole("button", { name: "Don't restart" }).click();
    await about.getByRole("button", { name: "Restart now" }).waitFor({ timeout: 5000 });
    expect(!(await page.evaluate(() => window.__PREVIEW__.installed)), "installed while git was busy");
    await page.keyboard.press("Escape");
    await about.waitFor({ state: "detached", timeout: 5000 });
    // It said so too, once ready, with Restart.
    const notice = await toast();
    expect(/Tributary 9\.9\.0 is ready/.test(notice), `toast "${notice}"`);
    await dismissToast();
  });

  await step("shows the WSL distribution whose git runs, and asks for git there when it has none", async () => {
    const debian = { distro: "Debian", path: "/home/sam/notebook", git: "2.47.3" };
    await page.evaluate((wsl) => (window.__PREVIEW__.wsl = wsl), debian);
    await page.keyboard.press("F5");
    const chip = page.locator(".status-bar .wsl-chip");
    await chip.waitFor({ timeout: 10_000 });
    expect((await chip.getAttribute("title")) === "Uses git 2.47.3 from Debian (WSL)", `the chip says "${await chip.getAttribute("title")}"`);
    expect((await page.locator(".status-bar .status-path").textContent()) === debian.path, "the folder isn't shown as Debian knows it");
    await accessible("the WSL chip", page, { within: ".status-bar" });

    // Neither Debian nor Windows has git: what to do, in Debian. Faked from the start, as the
    // app asks where git is when it opens, through sessionStorage, which outlives reloading.
    await page.addInitScript(() => {
      const fakes = sessionStorage.getItem("smoke.fakes");
      if (fakes) Object.assign(window.__PREVIEW__, JSON.parse(fakes));
    });
    const noGit = { path: null, version: null, old: false, needsCommandLineTools: false };
    await page.evaluate((fakes) => sessionStorage.setItem("smoke.fakes", JSON.stringify(fakes)), { wsl: { ...debian, git: null }, gitInstall: noGit });
    await page.reload();
    await page.locator(".status-bar .wsl-chip.fallback").waitFor({ timeout: 15_000 });
    const banner = page.locator(".git-needed-banner");
    await banner.waitFor({ timeout: 5000 });
    const says = await banner.textContent();
    expect(/git isn't installed in Debian \(WSL\)/.test(says) && !/this PC|this Mac/.test(says), `the banner says "${says}"`);
    // The reload reads the submodules again, and their notice (editor-kit is behind) comes in
    // after this banner, moving everything under it down: checked before it's there, the words
    // measured in one place are in another in the screenshot.
    await page.locator(".notice-banner", { hasText: "submodule editor-kit" }).waitFor({ timeout: 10_000 });
    await accessible("the banner asking for git in WSL", page, { within: ".git-needed-banner" });
    // Installed there: checking again finds it, and the banner goes.
    await page.evaluate((wsl) => (window.__PREVIEW__.wsl = wsl), debian);
    await banner.getByRole("button", { name: "Check again" }).click();
    await banner.waitFor({ state: "detached", timeout: 10_000 });
    await page.locator(".status-bar .wsl-chip:not(.fallback)").waitFor({ timeout: 5000 });

    await page.evaluate(() => sessionStorage.removeItem("smoke.fakes"));
    await page.reload();
    await page.waitForSelector(".commit-row", { timeout: 15_000 });
    expect((await page.locator(".status-bar .wsl-chip").count()) === 0, "the WSL chip stayed");
  });

  await step("shows its words in English, also for a language it has none for, and switches language in Settings", async () => {
    expect((await page.evaluate(() => document.documentElement.lang)) === "en", "the page isn't marked as English");
    // A language chosen that has no file (one taken out since, say) leaves it in English.
    await page.evaluate(() => localStorage.setItem("tributary.language", JSON.stringify("xx")));
    await page.reload();
    await page.waitForSelector(".commit-row", { timeout: 15_000 });
    const lang = await page.evaluate(() => document.documentElement.lang);
    expect(lang === "en", `the page is marked as ${lang}`);
    await page.locator(".menu-bar-item", { hasText: "Repository" }).waitFor({ timeout: 5000 });
    // The languages there are files for besides English (src/i18n/languages.ts).
    const others = [...readFileSync(new URL("../../../../../src/i18n/languages.ts", import.meta.url), "utf8").matchAll(/code: "([^"]+)"/g)].map((match) => match[1]).filter((code) => code !== "en");
    // The Language row's picker, whatever language the page is in: its first choice is the system's.
    const picker = page.locator("select.settings-select:has(option[value='system'])");
    const general = async () => {
      await page.keyboard.press("Control+Comma");
      await page.locator("#settings-tab-General").click();
      await page.locator(".settings-row").first().waitFor({ timeout: 5000 });
    };
    await general();
    if (others.length === 0) {
      // With English alone there's nothing to choose: no Language row in Settings.
      expect((await picker.count()) === 0, "Settings offers a language with only English");
      await page.keyboard.press("Escape");
    } else {
      // The language with no file shows as the system's, which is English here.
      expect((await picker.inputValue()) === "system", `the picker shows "${await picker.inputValue()}"`);
      // Choosing another one reloads the window in it, with its words.
      const code = others[0];
      const words = JSON.parse(readFileSync(new URL(`../../../../../src/i18n/locales/${code}.json`, import.meta.url), "utf8"));
      await picker.selectOption(code);
      await page.waitForFunction((code) => document.documentElement.lang === code, code, { timeout: 15_000 });
      await page.waitForSelector(".commit-row", { timeout: 15_000 });
      await page.locator(".menu-bar-item", { hasText: words["common.repository"] }).waitFor({ timeout: 5000 });
      // And Same as the system puts English back.
      await general();
      expect((await picker.inputValue()) === code, `the picker shows "${await picker.inputValue()}"`);
      await picker.selectOption("system");
      await page.waitForFunction(() => document.documentElement.lang === "en", null, { timeout: 15_000 });
      await page.waitForSelector(".commit-row", { timeout: 15_000 });
      await page.locator(".menu-bar-item", { hasText: "Repository" }).waitFor({ timeout: 5000 });
    }
    await page.evaluate(() => localStorage.removeItem("tributary.language"));
  });
}
