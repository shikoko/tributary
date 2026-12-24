// The smoke test: Worktrees, shortcuts, menus, the smallest window, signing in, who you commit as, signing, identities, remotes, diagnostics, updates, WSL, the list of Settings sections, protected branches and importing settings.
import { crowded } from "../../fits.mjs";
import accounts from "./app/accounts.mjs";
import identities from "./app/identities.mjs";
import importSettings from "./app/import.mjs";
import protectedBranches from "./app/protected.mjs";
import settingsList from "./app/settings-list.mjs";
import updates from "./app/updates.mjs";

export default async function (context) {
  const { page, step, still, restoreSize, accessible, expect, dismissToast, openNotebook } = context;
  await openNotebook();

  await step("opens a branch in a new worktree", async () => {
    await page.locator(".tab", { hasText: "notebook" }).first().dispatchEvent("mousedown", { button: 0 });
    await page.locator(".head-chip", { hasText: "main" }).waitFor({ timeout: 10_000 });
    await page.locator(".ref-pill", { hasText: "feature/themes" }).first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Open in a new worktree" }).click();
    await page.getByRole("button", { name: "Create worktree" }).click();
    await page.locator(".head-chip", { hasText: "feature/themes" }).waitFor({ timeout: 15_000 });
    await page.locator(".tab.active", { hasText: "notebook-feature-themes" }).waitFor({ timeout: 5000 });
    // The sidebar reads the worktrees after the tab opens: counted once they're there, as
    // counting straight away found none now and then.
    await page.waitForFunction(() => document.querySelectorAll(".sidebar-worktree").length === 2, null, { timeout: 10_000 }).catch(() => {});
    const entries = await page.locator(".sidebar-worktree").count();
    expect(entries === 2, `${entries} worktrees in the sidebar`);
    await dismissToast();
  });

  await step("lists the keyboard shortcuts in groups, finds one, and fits a short window", async () => {
    const size = page.viewportSize();
    // Shorter than the list: it used to run past the window's top and bottom.
    await page.setViewportSize({ width: 1100, height: 560 });
    try {
      await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
      await page.locator(".menu-item", { hasText: "Keyboard Shortcuts" }).click();
      const dialog = page.locator(".shortcuts-window");
      const rows = dialog.locator(".shortcut-row");
      await rows.filter({ hasText: "Cherry-pick it onto that branch" }).waitFor({ timeout: 5000 });
      const box = await dialog.boundingBox();
      expect(box.y >= 0 && box.y + box.height <= 560, `the window runs from ${box.y} to ${box.y + box.height}, past the 560px window`);
      expect(await dialog.locator(".shortcuts-body").evaluate((element) => element.scrollHeight > element.clientHeight), "the list doesn't scroll inside the window");
      // Each key a keycap of its own: Ctrl and K apart.
      expect((await rows.filter({ hasText: "Command palette" }).locator("kbd").count()) === 2, "the palette's keys aren't two keycaps");
      await accessible("the keyboard shortcuts");
      // Typing finds them in every group: the search box has the keyboard from the start.
      await page.keyboard.type("cherry");
      await page.waitForFunction(() => document.querySelectorAll(".shortcuts-window .shortcut-row").length === 1, null, { timeout: 5000 });
      expect((await rows.first().textContent()).includes("Cherry-pick"), "searching for cherry didn't find the cherry-pick");
      await dialog.locator(".shortcuts-find").fill("");
      // A group on its own, then all again.
      await dialog.locator(".shortcuts-nav button", { hasText: "Tabs" }).click();
      await page.waitForFunction(() => [...document.querySelectorAll(".shortcuts-window .shortcuts-group h3")].map((h) => h.textContent).join() === "Tabs", null, { timeout: 5000 });
      await dialog.locator(".shortcuts-nav button", { hasText: "All" }).click();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      await restoreSize(size);
    }
  });

  await step("works the menus from the keyboard", async () => {
    await page.locator("body").press("F10");
    const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
    await page.locator(".context-menu").waitFor();
    const first = await focused();
    await page.keyboard.press("ArrowDown");
    const second = await focused();
    await page.keyboard.press("ArrowRight");
    const nextMenu = await focused();
    await accessible("a menu");
    await page.keyboard.press("Escape");
    await page.locator(".context-menu").waitFor({ state: "detached" });
    expect(first && second && first !== second && nextMenu !== second, `focus went ${first} → ${second} → ${nextMenu}`);
  });

  await step("opens menus and panels joined to what opened them: the menu bar, a tab, the workspaces and a toolbar button", async () => {
    // Each hangs from its button, an edge lined up with the button's, the outline round the
    // button running down into it (Joint.tsx), and the button in the panel's colour; and
    // none of that once it's closed.
    const joined = async (button, open, panel, align, what) => {
      await open();
      await page.locator(panel).waitFor({ timeout: 5000 });
      const wrong = await button.evaluate(
        (element, [selector, align]) => {
          const panel = document.querySelector(selector).getBoundingClientRect();
          const joint = document.querySelector(".joint")?.getBoundingClientRect();
          const b = element.getBoundingClientRect();
          const box = { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) };
          const off = (a, b) => Math.abs(a - b) > 0.5;
          const problems = [];
          if (off(panel[align], box[align])) problems.push(`its ${align} edge is at ${panel[align]}, the button's at ${box[align]}`);
          if (off(panel.top, box.bottom + 6)) problems.push(`its top is at ${panel.top}, the button's bottom at ${box.bottom}`);
          if (!joint) problems.push("there's no outline joining them");
          else if (off(joint.left, box.left) || off(joint.right, box.right) || off(joint.top, box.top) || off(joint.bottom, panel.top + 1))
            problems.push(`the outline is at ${joint.left}–${joint.right}, ${joint.top}–${joint.bottom}`);
          if (element.dataset.joined === undefined) problems.push("the button isn't in the panel's colour");
          return problems.join("; ");
        },
        [panel, align],
      );
      expect(!wrong, `${what}: ${wrong}`);
      await page.mouse.click(5, page.viewportSize().height - 5);
      await page.locator(panel).waitFor({ state: "detached", timeout: 5000 });
      const left = [await page.locator(".joint, .joint-flare").count(), await button.getAttribute("data-joined")];
      expect(left[0] === 0 && left[1] === null, `${what}, closed: ${left[0]} outlines left, the button's colour ${left[1]}`);
    };
    const file = page.locator(".menu-bar-item", { hasText: "File" });
    if (await file.count()) await joined(file, () => file.dispatchEvent("mousedown", { button: 0 }), ".context-menu", "left", "the File menu");
    const tab = page.locator(".tab[data-path]").first();
    await joined(tab, () => tab.click({ button: "right" }), ".context-menu", "left", "a tab's menu");
    const switcher = page.locator(".workspace-switch");
    await joined(switcher, () => switcher.click(), ".workspace-panel", "left", "the workspaces");
    const push = page.getByRole("button", { name: "More push options" });
    if (await push.isEnabled()) await joined(push, () => push.click(), ".context-menu", "right", "Push's menu");
  });

  await step("fits the smallest window: the sidebar as a strip, every window a command opens, Settings, About, the View panel and a long menu", async () => {
    // 900 by 560, the smallest the window can be (tauri.conf.json), with the sidebar and the
    // details open: no window inside it runs past its edges out of reach, and no words sit on
    // other words or are cut off without an ellipsis (fits.mjs).
    const size = page.viewportSize();
    await page.setViewportSize({ width: 900, height: 560 });
    const fits = async (where) => {
      await still();
      const found = await page.evaluate(`(${crowded})()`);
      expect(found.length === 0, `${where}, in the smallest window: ${found.slice(0, 4).join("; ")}`);
    };
    const open = ".dialog-backdrop, .context-menu, .view-panel";
    const closeAll = async () => {
      for (let tries = 0; tries < 4 && (await page.locator(open).count()) > 0; tries++) await page.keyboard.press("Escape");
      await page.locator(open).first().waitFor({ state: "detached", timeout: 5000 });
    };
    const palette = page.getByRole("dialog", { name: "Commands" });
    const command = async (label) => {
      await page.keyboard.press("Control+k");
      await palette.locator("input").fill(label);
      const first = palette.locator("li").first();
      await first.waitFor({ timeout: 5000 });
      // One this repository doesn't offer just now is left out.
      if (!((await first.textContent()) ?? "").startsWith(label)) {
        await page.keyboard.press("Escape");
        return false;
      }
      await page.keyboard.press("Enter");
      await palette.waitFor({ state: "detached", timeout: 5000 });
      await page.waitForTimeout(300);
      return true;
    };
    try {
      await closeAll();
      await fits("the repository");
      // The sidebar is a strip of icons beside the list. One opens it over the list, at its
      // section; Esc closes it, with the focus back on the icon.
      await page.locator(".sidebar-strip").waitFor({ timeout: 5000 });
      expect((await page.locator(".sidebar-frame").count()) === 0, "the sidebar takes its full width in the smallest window");
      const tagsIcon = page.locator(".sidebar-strip-button[data-section=tags]");
      await tagsIcon.click();
      const over = page.locator(".sidebar-over");
      await over.locator('[data-tour="section-tags"] .sidebar-heading[aria-expanded="true"]').waitFor({ timeout: 5000 });
      await fits("the sidebar over the list");
      await accessible("the sidebar's strip, open at Tags");
      // A tag's lane lights up from its label there too, and goes out with the sidebar when
      // Esc closes it under the pointer. The pointer rests on a part of the tag's row with no
      // label of the list under it: a label it's left on when the sidebar goes lights its own
      // lane, as it should, and WebKit tells the page so straight away, without the pointer moving.
      const tag = over.locator('[data-tour="section-tags"] .sidebar-item').first();
      const spot = await tag.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const y = box.top + box.height / 2;
        const middle = box.left + box.width / 2;
        for (let step = 0; step < box.width / 2 - 8; step += 6) {
          for (const x of [middle - step, middle + step]) {
            if (!document.elementsFromPoint(x, y).some((under) => under.closest(".commit-list .ref-pill"))) return { x: x - box.left, y: y - box.top };
          }
        }
        return null;
      });
      expect(spot !== null, "every part of the tag's row in the sidebar has a label of the list under it");
      await tag.hover({ position: spot });
      await page.locator(".commit-list.lane-lit").waitFor({ timeout: 5000 });
      await page.keyboard.press("Escape");
      await over.waitFor({ state: "detached", timeout: 5000 });
      await page.waitForFunction(() => !document.querySelector(".commit-list.lane-lit"), null, { timeout: 2000 }).catch(() => {
        throw new Error("a tag's lane stayed lit after its label went with the sidebar");
      });
      expect(await tagsIcon.evaluate((element) => element === document.activeElement), "the focus didn't go back to the strip's Tags icon");
      for (const label of ["Go to Commit", "New Branch", "New Tag", "New Worktree", "Stash Changes", "Prune Branches", "Restore Branch", "Recover Commits", "Find What Broke (Bisect)", "Repository Settings", "Shelves", "Local History", "What Makes It Big", "Check Project Setup", "Clean Up Git LFS Files", "Force Push", "Clone Repository", "Tours", "Third-Party Licences", "Why Is a File Ignored", "Keyboard Shortcuts"]) {
        if (!(await command(label))) continue;
        await fits(label);
        await closeAll();
      }
      // Settings, section by section.
      await page.keyboard.press("Control+,");
      const sections = page.locator(".settings-nav [role=tab]");
      await sections.first().waitFor({ timeout: 5000 });
      for (let index = 0; index < (await sections.count()); index++) {
        await sections.nth(index).click();
        await fits(`Settings → ${((await sections.nth(index).textContent()) ?? "").trim()}`);
      }
      await closeAll();
      // About is taller than the window: it scrolls, from its top down to its buttons.
      expect(await command("About Tributary"), "About Tributary isn't in the command palette");
      await fits("About");
      const about = page.locator(".about-window");
      const backdrop = page.locator(".dialog-backdrop");
      await backdrop.evaluate((element) => element.scrollTo(0, 0));
      expect((await about.boundingBox()).y >= 0, "About's top is out of reach");
      await backdrop.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      const buttons = await about.locator(".dialog-buttons").boundingBox();
      expect(buttons.y + buttons.height <= 560, "About's buttons are out of reach");
      await closeAll();
      // The View panel ends inside the window, and scrolls to the rest.
      await page.keyboard.press("Control+Shift+O");
      const panel = page.locator(".view-panel");
      await panel.waitFor({ timeout: 5000 });
      await fits("the View panel");
      expect(await panel.evaluate((element) => element.scrollHeight > element.clientHeight), "the View panel doesn't scroll in the smallest window");
      // Esc closes it, and nothing behind it: the commit stays selected, with its details open.
      const selected = page.locator(".commit-row.selected");
      expect((await selected.count()) === 1, "no commit was selected behind the View panel");
      await closeAll();
      expect((await selected.count()) === 1, "Esc in the View panel let go of the selected commit too");
      // The menu bar's View menu, taller than the window: its last item is in reach.
      await page.locator("body").press("F10");
      await page.locator(".context-menu").waitFor({ timeout: 5000 });
      await page.keyboard.press("ArrowRight");
      await fits("the View menu");
      await page.keyboard.press("End");
      // WebKit scrolls to an item a moment after it takes the focus.
      await page.waitForFunction(() => document.activeElement?.matches(".context-menu .menu-item") && document.activeElement.getBoundingClientRect().bottom <= 560, null, { timeout: 3000 }).catch(() => {});
      const last = await page.evaluate(() => document.activeElement?.getBoundingClientRect().bottom ?? 0);
      expect(last > 0 && last <= 560, `the View menu's last item ends ${Math.round(last)}px down, below the window`);
      await closeAll();
      // Esc on the list lets go of the commit: the details slide away, and the list has room
      // for the commits' ids again, in a column that opens once the list's width stays put.
      await page.locator(".commit-list").focus();
      await page.keyboard.press("Escape");
      await page.locator(".details-frame").waitFor({ state: "detached", timeout: 5000 });
      await fits("the repository without the details");
      expect((await page.locator(".cell.sha").count()) > 0, "no commit ids without the details, in the smallest window");
    } finally {
      await restoreSize(size);
    }
  });

  await accounts(context);
  await identities(context);
  await updates(context);
  await settingsList(context);
  await protectedBranches(context);
  await importSettings(context);
}
