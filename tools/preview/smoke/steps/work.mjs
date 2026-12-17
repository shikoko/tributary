// The smoke test: Local history, why a file is ignored, shelves and Simple mode, cherry-picking by dragging, moving a branch, and tours.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function ({ page, demos, step, accessible, expect, toast, dismissToast, row, openNotebook }) {
  await openNotebook();

  await step("keeps a local history snapshot and puts a file back from it", async () => {
    const file = join(demos.notebook, "README.md");
    const before = readFileSync(file, "utf8");
    writeFileSync(file, `${before}\nA line worth keeping.\n`);
    await page.locator(".menu-bar-item", { hasText: "Repository" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Local History" }).click();
    const dialog = page.locator(".local-history-dialog");
    await dialog.getByRole("button", { name: "Keep a snapshot now" }).click();
    await dialog.locator(".history-files li", { hasText: "README.md" }).waitFor({ timeout: 10_000 });
    writeFileSync(file, "Overwritten by mistake\n");
    await dialog.locator(".history-files li", { hasText: "README.md" }).getByRole("button", { name: "Restore" }).click();
    const text = await toast();
    expect(text.includes("Restored README.md from the local history"), `toast "${text}"`);
    expect(readFileSync(file, "utf8").includes("A line worth keeping."), "not restored");
    writeFileSync(file, before);
    await dismissToast();
  });

  await step("explains Why Is a File Ignored first, then finds the rule", async () => {
    const ignore = join(demos.notebook, ".gitignore");
    const before = existsSync(ignore) ? readFileSync(ignore, "utf8") : null;
    writeFileSync(ignore, `${before ?? ""}\n# Scratch\n*.scratch\n`);
    writeFileSync(join(demos.notebook, "notes.scratch"), "scratch");
    const openTool = async () => {
      await page.locator(".menu-bar-item", { hasText: "Repository" }).dispatchEvent("mousedown", { button: 0 });
      await page.getByRole("menuitem", { name: "Tools" }).click();
      await page.getByRole("menuitem", { name: "Why Is a File Ignored…" }).click();
    };
    await openTool();
    const intro = page.locator(".ignore-window", { hasText: "Choose the file" });
    await intro.waitFor({ timeout: 10_000 });
    await page.evaluate((pick) => Object.assign(window.__PREVIEW__, { pick }), join(demos.notebook, "notes.scratch"));
    await intro.getByRole("button", { name: "Choose a file…" }).click();
    const answer = page.locator(".ignore-window", { hasText: "Why notes.scratch is left out" });
    await answer.locator(".ignore-rule-card", { hasText: "*.scratch" }).waitFor({ timeout: 10_000 });
    await answer.locator("button.secondary-button", { hasText: "Close" }).click();
    // Without the introduction: straight to choosing a file.
    await openTool();
    await intro.getByText("Don't show this again").click();
    await intro.getByRole("button", { name: "Cancel" }).click();
    await page.evaluate((pick) => Object.assign(window.__PREVIEW__, { pick }), join(demos.notebook, "README.md"));
    await openTool();
    await page.locator(".ignore-window", { hasText: "README.md isn't ignored" }).waitFor({ timeout: 10_000 });
    await page.locator(".ignore-window button.secondary-button", { hasText: "Close" }).click();
    // Settings brings it back.
    await page.keyboard.press("Control+Comma");
    const toggle = page.getByRole("switch", { name: "Introduce Why Is a File Ignored…" }).or(page.getByLabel("Introduce Why Is a File Ignored…"));
    expect(!(await toggle.isChecked()), "the introduction is still on");
    await toggle.click();
    await page.keyboard.press("Escape");
    await openTool();
    await intro.waitFor({ timeout: 10_000 });
    await intro.getByRole("button", { name: "Cancel" }).click();
    if (before === null) rmSync(ignore);
    else writeFileSync(ignore, before);
    rmSync(join(demos.notebook, "notes.scratch"));
  });

  await step("shows the shelves, and switches to Simple mode and back", async () => {
    await page.locator(".menu-bar-item", { hasText: "Repository" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Shelves" }).click();
    const shelves = page.locator(".shelves-dialog");
    await shelves.getByText("On the shelves").waitFor({ timeout: 10_000 });
    await shelves.locator(".shelves-status").waitFor({ state: "detached", timeout: 20_000 }).catch(() => {});
    await shelves.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator(".menu-bar-item", { hasText: "View" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Simple Mode" }).click();
    await page.locator(".simple-view").getByRole("heading", { name: "My changes" }).waitFor({ timeout: 10_000 });
    await page.getByRole("button", { name: "Full view" }).click();
    await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
  });

  await step("cherry-picks a commit dragged onto a branch that isn't checked out, and undoes it", async () => {
    const was = (await page.locator('.tabs > .tab[aria-selected="true"]').textContent()).trim();
    await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
    await row("Export notes as Markdown").waitFor({ timeout: 10_000 });
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, "-c", "user.name=Sam Okafor", "-c", "user.email=sam@example.com", ...args], { encoding: "utf8" }).trim();
    // A commit on a branch of its own, and a branch to pick it onto: on a commit with no
    // other labels, so its label is the one the row shows.
    const bare = git("log", "--format=%H%x09%D", "-30", "main").split("\n").slice(1).find((line) => line.endsWith("\t"))?.split("\t")[0];
    expect(bare, "no commit without labels to put the branch on");
    // Made with git's plumbing, so the files on disk stay as they are.
    const head = git("rev-parse", "HEAD");
    const blob = execFileSync("git", ["-C", demos.notebook, "hash-object", "-w", "--stdin"], { input: "Things to pick up.\n", encoding: "utf8" }).trim();
    const listing = `${git("ls-tree", "HEAD")}\n100644 blob ${blob}\tPICK.md\n`;
    const tree = execFileSync("git", ["-C", demos.notebook, "mktree"], { input: listing, encoding: "utf8" }).trim();
    git("branch", "pick-source", git("commit-tree", tree, "-p", head, "-m", "Add a pick list"));
    git("branch", "pick-target", bare);
    await page.keyboard.press("F5");
    const source = row("Add a pick list");
    await source.waitFor({ timeout: 10_000 });
    const dragOnto = async (target) => {
      const from = await source.locator(".cell.description").first().boundingBox();
      await page.mouse.move(from.x + 40, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + 50, from.y + from.height / 2, { steps: 3 });
      // Where it is once the press has selected the row: the list can move.
      await page.waitForTimeout(300);
      const to = await target.boundingBox();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
      expect(await target.evaluate((element) => element.classList.contains("drop-target")), "the branch isn't marked as where it goes");
      await page.mouse.up();
    };
    // Onto its label in the graph: picked without checking it out, and Undo takes it back off.
    await dragOnto(page.locator('.commit-row .ref-pill[data-drop-branch="pick-target"]'));
    let text = await toast();
    expect(/Cherry-picked [0-9a-f]{7} onto pick-target/.test(text), `toast "${text}"`);
    expect(git("log", "-1", "--format=%s", "pick-target") === "Add a pick list", "pick-target doesn't have the commit");
    expect(git("rev-parse", "pick-target^") === bare, "the commit wasn't put on pick-target's tip");
    expect(git("rev-parse", "HEAD") === head && git("branch", "--show-current") === "main", "the checkout changed");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    text = await toast();
    expect(/Took [0-9a-f]{7} back off pick-target/.test(text), `toast "${text}"`);
    expect(git("rev-parse", "pick-target") === bare, "Undo didn't move pick-target back");
    await dismissToast();
    // Onto it in the sidebar too; a second time, it says the branch has it already.
    const inSidebar = page.locator('.sidebar-item[data-drop-branch="pick-target"]');
    await dragOnto(inSidebar);
    text = await toast();
    expect(/onto pick-target/.test(text), `toast "${text}"`);
    await dismissToast();
    await dragOnto(inSidebar);
    await page.locator(".error-banner", { hasText: "pick-target already has" }).waitFor({ timeout: 10_000 });
    // A refresh (as after a fetch, or when files change) leaves it there to be read.
    await page.keyboard.press("F5");
    await page.waitForTimeout(1500);
    expect(await page.locator(".error-banner", { hasText: "pick-target already has" }).isVisible(), "a refresh took the error away");
    await page.locator(".error-banner").getByRole("button", { name: "Dismiss" }).click();
    git("branch", "-D", "pick-source", "pick-target");
    await page.keyboard.press("F5");
    await page.locator(".tabs > .tab[data-path]").filter({ hasText: new RegExp(`^${was}$`) }).dispatchEvent("mousedown", { button: 0 });
    await page.locator('.tabs > .tab[aria-selected="true"]', { hasText: was }).waitFor({ timeout: 10_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
  });

  await step("moves a branch by dropping its label on a commit, pushes it there, and undoes it", async () => {
    const was = (await page.locator('.tabs > .tab[aria-selected="true"]').textContent()).trim();
    await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
    await row("Export notes as Markdown").waitFor({ timeout: 10_000 });
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, "-c", "user.name=Sam Okafor", "-c", "user.email=sam@example.com", ...args], { encoding: "utf8" }).trim();
    const short = (id) => id.slice(0, 7);
    const summary = (id) => git("log", "-1", "--format=%s", id);
    // testing, pushed to origin, on a commit of main's with no labels; the next such commit,
    // newer, to move it to. Both near the top, where their rows are drawn.
    const bare = git("log", "--first-parent", "--format=%H%x09%D", "-30", "main").split("\n").slice(1).filter((line) => line.endsWith("\t")).map((line) => line.split("\t")[0]);
    expect(bare.length >= 2, "no two commits without labels to move the branch between");
    const [newer, older] = bare;
    const forward = Number(git("rev-list", "--count", `${older}..${newer}`));
    git("branch", "testing", older);
    git("push", "-q", "-u", "origin", "testing");
    const there = () => git("rev-parse", "refs/remotes/origin/testing");
    const onOrigin = () => git("ls-remote", "origin", "refs/heads/testing").split("\t")[0];
    await page.keyboard.press("F5");
    const label = page.locator('.commit-row .ref-pill[data-drop-branch="testing"]');
    await label.waitFor({ timeout: 10_000 });
    // Dragging it: a dashed copy of the label shows on the row it would move to.
    const dragTo = async (target, check) => {
      const from = await label.boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 3 });
      await page.waitForTimeout(300);
      const to = await row(target).locator(".cell.description").first().boundingBox();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
      await check?.();
      await page.mouse.up();
    };
    await dragTo(summary(newer), async () => {
      const copy = page.locator(".ref-pill.drop-preview", { hasText: "testing" });
      await copy.waitFor({ timeout: 2000 });
      const [copyBox, rowBox] = [await copy.boundingBox(), await row(summary(newer)).boundingBox()];
      expect(copyBox.y >= rowBox.y && copyBox.y + copyBox.height <= rowBox.y + rowBox.height, "the dashed label isn't on the row it would move to");
      expect(await label.evaluate((element) => element.classList.contains("drag-source")), "the label being dragged isn't faded");
    });
    expect((await page.locator(".ref-pill.drop-preview").count()) === 0, "the dashed label stayed after the drop");
    // Moving comes first, saying how far, then pushing it there, then the merges.
    const items = page.locator(".context-menu .menu-item");
    await items.first().locator(".menu-detail", { hasText: `Forward ${forward} commit` }).waitFor({ timeout: 5000 });
    const labels = (await items.allTextContents()).map((text) => text.trim());
    expect(labels[0].startsWith("Move testing here"), `the menu starts with ${labels[0]}`);
    expect(labels[1].startsWith("Move testing here and push it to origin"), `then ${labels[1]}`);
    expect(labels[2].startsWith("Merge testing into main"), `then ${labels[2]}`);
    await items.nth(1).locator(".menu-detail", { hasText: "origin/testing moves too" }).waitFor({ timeout: 5000 });
    await accessible("the menu of a branch dropped on a commit");
    await items.nth(1).click();
    let text = await toast(`Moved testing to ${short(newer)}`);
    expect(text.startsWith(`Moved testing to ${short(newer)} and pushed it to origin`), `toast "${text}"`);
    expect(git("rev-parse", "testing") === newer && onOrigin() === newer && there() === newer, "testing wasn't moved and pushed");
    expect(git("branch", "--show-current") === "main", "the checkout changed");
    // Undo moves it back, there too: a force push, as that takes commits off it.
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    text = await toast(`Moved testing to ${short(older)}`);
    expect(text.startsWith(`Moved testing to ${short(older)} and force pushed it to origin`), `toast "${text}"`);
    expect(git("rev-parse", "testing") === older && onOrigin() === older, "Undo didn't put testing back");
    await dismissToast();

    // From the commit's menu, with no dragging: moved, and not pushed.
    await row(summary(newer)).click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Move a branch here" }).hover();
    const choice = page.locator(".menu-item", { hasText: /^testing/ });
    await choice.locator(".menu-detail", { hasText: `Forward ${forward} commit` }).waitFor({ timeout: 5000 });
    await choice.click();
    text = await toast(`Moved testing to ${short(newer)}`);
    expect(!text.includes("pushed"), `toast "${text}"`);
    expect(git("rev-parse", "testing") === newer && onOrigin() === older, "testing wasn't moved, or was pushed");
    await dismissToast();

    // A commit only testing has: moving it away asks first, and Undo puts it back.
    const own = git("commit-tree", git("rev-parse", `${newer}^{tree}`), "-p", newer, "-m", "Point the test server at the staging data");
    git("update-ref", "refs/heads/testing", own);
    await page.keyboard.press("F5");
    await row("Point the test server at the staging data").waitFor({ timeout: 10_000 });
    await dragTo(summary(older));
    await page.locator(".context-menu .menu-item").first().locator(".menu-detail .bad", { hasText: "1 commit would be left on no branch" }).waitFor({ timeout: 5000 });
    await page.locator(".context-menu .menu-item").first().click();
    const dialog = page.locator(".dialog", { hasText: "Move testing?" });
    await dialog.getByText("1 commit will no longer be on any branch. You can put it back with Undo.").waitFor({ timeout: 5000 });
    await dialog.getByText("origin/testing stays where it is until you push testing.").waitFor();
    await accessible("asking before a move leaves a commit on no branch");
    await dialog.getByRole("button", { name: "Move testing" }).click();
    await toast(`Moved testing to ${short(older)}`);
    expect(git("rev-parse", "testing") === older, "testing wasn't moved");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    await toast(`Moved testing to ${short(own)}`);
    expect(git("rev-parse", "testing") === own, "Undo didn't put testing back on its own commit");
    await dismissToast();

    // The checked-out branch: moved back keeping the files, or changing them to match.
    const mainLabel = page.locator('.commit-row .ref-pill[data-drop-branch="main"]');
    const from = await mainLabel.boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 3 });
    await page.waitForTimeout(300);
    const to = await row(summary(older)).locator(".cell.description").first().boundingBox();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    const reset = (await page.locator(".context-menu .menu-item").allTextContents()).map((text) => text.trim());
    expect(reset.length === 2 && reset[0].startsWith("Move main here and keep your files as they are") && reset[1].startsWith("Move main here and change your files to match…"), `the checked-out branch's menu: ${reset}`);
    await page.keyboard.press("Escape");

    git("push", "-q", "origin", "--delete", "testing");
    git("branch", "-D", "testing");
    await page.keyboard.press("F5");
    await page.locator(".tabs > .tab[data-path]").filter({ hasText: new RegExp(`^${was}$`) }).dispatchEvent("mousedown", { button: 0 });
    await page.locator('.tabs > .tab[aria-selected="true"]', { hasText: was }).waitFor({ timeout: 10_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
  });

  await step("remembers what dropping a branch does from its menu's tick box, says so while dragging, and Shift shows every choice", async () => {
    const was = (await page.locator('.tabs > .tab[aria-selected="true"]').textContent()).trim();
    await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
    await page.locator('.tabs > .tab[aria-selected="true"]', { hasText: /^notebook$/ }).waitFor({ timeout: 10_000 });
    await row("Export notes as Markdown").waitFor({ timeout: 10_000 });
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, "-c", "user.name=Sam Okafor", "-c", "user.email=sam@example.com", ...args], { encoding: "utf8" }).trim();
    const short = (id) => id.slice(0, 7);
    const summary = (id) => git("log", "-1", "--format=%s", id);
    const remembered = () => page.evaluate(() => JSON.parse(localStorage.getItem("tributary.drops.branch") ?? '"ask"'));
    // testing (not pushed) on a commit of main's with no labels, and the next such commit, newer.
    const bare = git("log", "--first-parent", "--format=%H%x09%D", "-30", "main").split("\n").slice(1).filter((line) => line.endsWith("\t")).map((line) => line.split("\t")[0]);
    expect(bare.length >= 2, "no two commits without labels to move the branch between");
    const [newer, older] = bare;
    git("branch", "testing", older);
    await page.keyboard.press("F5");
    const label = page.locator('.commit-row .ref-pill[data-drop-branch="testing"]');
    await label.waitFor({ timeout: 10_000 });
    expect((await remembered()) === "ask", "a drop starts out showing the choices");
    // Where testing's label is once the list has stopped moving (a reload can still scroll it).
    const steadyLabel = async () => {
      let box = await label.boundingBox();
      for (let tries = 0; tries < 20; tries++) {
        await page.waitForTimeout(150);
        const next = await label.boundingBox();
        if (next && box && next.x === box.x && next.y === box.y) return next;
        box = next;
      }
      throw new Error("testing's label kept moving");
    };
    // Drags testing's label onto a commit's row; `during` runs before the drop, and `shift` holds
    // Shift as it's let go. A failure lets go of the mouse and closes what it opened.
    const dragTo = async (target, { during, shift = false } = {}) => {
      const from = await steadyLabel();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      try {
        await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 3 });
        await page.waitForTimeout(300);
        const pressed = await page.locator(".drag-ghost").textContent();
        if (pressed !== "testing") {
          const now = await label.boundingBox();
          expect(false, `the drag picked up "${pressed}", not testing's label: pressed at y ${Math.round(from.y)}, the label is now at y ${Math.round(now?.y ?? -1)}`);
        }
        const to = await row(target).locator(".cell.description").first().boundingBox();
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
        await during?.();
      } catch (error) {
        await page.keyboard.press("Escape");
        await page.mouse.up();
        throw error;
      }
      if (shift) await page.keyboard.down("Shift");
      await page.mouse.up();
      if (shift) await page.keyboard.up("Shift");
    };
    const menu = page.locator(".context-menu");
    const box = menu.getByRole("menuitemcheckbox", { name: "Do this every time I drop a branch" });

    // Nothing remembered: the label being dragged is just its name, and dropping it shows the
    // choices, the tick box last and unticked. Ticking it leaves the menu open.
    await dragTo(summary(newer), {
      during: async () => {
        const ghost = page.locator(".drag-ghost");
        expect((await ghost.textContent()) === "testing", `the dragged label says "${await ghost.textContent()}"`);
      },
    });
    await box.waitFor({ timeout: 5000 });
    expect((await box.getAttribute("aria-checked")) === "false", "the tick box starts ticked");
    const labels = (await menu.locator(".menu-item").allTextContents()).map((text) => text.trim());
    expect(labels.at(-1) === "Do this every time I drop a branch", `the menu ends with ${labels.at(-1)}`);
    await box.click();
    expect((await box.getAttribute("aria-checked")) === "true", "ticking the box didn't tick it");
    expect(await menu.isVisible(), "ticking the box closed the menu");
    expect((await remembered()) === "ask", "ticking the box remembered something before a choice");
    await accessible("the drop menu with its tick box ticked");
    await menu.locator(".menu-item", { hasText: /^Move testing here/ }).first().click();
    await toast(`Moved testing to ${short(newer)}`);
    expect(git("rev-parse", "testing") === newer, "testing wasn't moved");
    expect((await remembered()) === "move", `remembered "${await remembered()}"`);
    await dismissToast();

    // Now the dragged label says what a drop does, and how to see every choice; holding Shift
    // turns it back into the name. Dropping moves the branch straight away, with no menu.
    await dragTo(summary(older), {
      during: async () => {
        const ghost = page.locator(".drag-ghost");
        await ghost.locator("span", { hasText: /^Move testing here$/ }).waitFor({ timeout: 2000 });
        await ghost.locator(".ghost-hint", { hasText: "Hold Shift for every choice" }).waitFor();
        await page.keyboard.down("Shift");
        await page.waitForFunction(() => document.querySelector(".drag-ghost")?.textContent === "testing", null, { timeout: 2000 });
        await page.keyboard.up("Shift");
        await ghost.locator(".ghost-hint").waitFor({ timeout: 2000 });
      },
    });
    await toast(`Moved testing to ${short(older)}`);
    expect((await menu.count()) === 0, "a menu opened for a drop that moves the branch");
    expect(git("rev-parse", "testing") === older, "the drop didn't move testing");
    await dismissToast();

    // Shift as it's dropped: every choice, the box ticked; unticking it goes back to asking.
    await dragTo(summary(newer), { shift: true });
    await box.waitFor({ timeout: 5000 });
    expect((await box.getAttribute("aria-checked")) === "true", "the tick box isn't ticked for the remembered choice");
    await box.click();
    expect((await box.getAttribute("aria-checked")) === "false", "unticking the box didn't untick it");
    expect((await remembered()) === "ask", "unticking the box didn't forget the choice");
    await page.keyboard.press("Escape");
    expect(git("rev-parse", "testing") === older, "the Shift drop moved testing");

    // Settings → General has the same choice.
    await page.keyboard.press("Control+,");
    const choice = page.getByRole("combobox", { name: "When you drop a branch on a commit" });
    await choice.waitFor({ timeout: 5000 });
    expect((await choice.inputValue()) === "ask", `Settings shows "${await choice.inputValue()}"`);
    await choice.selectOption({ label: "Merge it into the checked-out branch" });
    expect((await remembered()) === "merge", "choosing in Settings didn't change what a drop does");
    await choice.selectOption({ label: "Show the choices" });
    await page.keyboard.press("Escape");
    await page.locator(".settings-nav").waitFor({ state: "detached", timeout: 5000 });

    git("branch", "-D", "testing");
    await page.keyboard.press("F5");
    await page.locator(".tabs > .tab[data-path]").filter({ hasText: new RegExp(`^${was}$`) }).dispatchEvent("mousedown", { button: 0 });
    await page.locator('.tabs > .tab[aria-selected="true"]', { hasText: was }).waitFor({ timeout: 10_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
  });

  await step("takes a tour from Help → Tours", async () => {
    await page.locator(".menu-bar-item", { hasText: "Help" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Tours" }).click();
    await page.locator(".tours-dialog li", { hasText: "Getting started" }).getByRole("button").click();
    const card = page.locator(".tour-card");
    await card.getByRole("heading", { name: "The graph" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("ArrowRight");
    await card.locator("h3").filter({ hasNotText: "The graph" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await card.waitFor({ state: "detached", timeout: 5000 });
  });
}
