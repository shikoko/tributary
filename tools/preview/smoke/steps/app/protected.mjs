// The smoke test's app steps, continued: the protected branches in a repository's settings.

/** Runs after `app/updates.mjs`, on the same window and demos. */
export default async function ({ page, step, expect, accessible }) {
  const settings = page.locator(".settings-window");
  const openPage = async () => {
    await page.getByRole("button", { name: "Repository settings" }).click();
    await settings.getByRole("tab", { name: "Protected branches" }).click();
    await settings.getByRole("heading", { name: "Protected branches", exact: true }).waitFor({ timeout: 5000 });
  };
  const close = async () => {
    await settings.getByRole("button", { name: "Done" }).click();
    await settings.waitFor({ state: "detached", timeout: 5000 });
  };
  const list = settings.getByRole("list", { name: "Protected branches" });
  const add = settings.getByRole("button", { name: "Add a branch" });
  const picker = settings.getByRole("dialog", { name: "Add a branch" });
  const names = () => list.locator(".protected-name").allTextContents();
  /** feature/themes in the sidebar, and whether it's marked as protected there. */
  const themes = page.locator(".sidebar .sidebar-item", { hasText: "themes" }).first();
  const marked = async () => (await themes.getByTitle("feature/themes is protected").count()) > 0;

  await step("lists the protected branches in the repository's settings, and says which it doesn't have", async () => {
    await openPage();
    // Protected to begin with: main is there, develop and master aren't.
    expect((await names()).join() === "main,develop,master", `it lists ${await names()}`);
    await settings.getByRole("heading", { name: "3 protected" }).waitFor({ timeout: 5000 });
    expect((await list.getByText("Not in this repository").count()) === 2, "it doesn't say which aren't in the repository");
    expect((await list.getByRole("listitem").filter({ hasText: "main" }).getByText("Not in this repository").count()) === 0, "it says main isn't in the repository");
    // The rows line up: each name starts, and each × ends, where the others do.
    const edges = await list.getByRole("listitem").evaluateAll((rows) => rows.map((row) => [row.querySelector(".protected-name").getBoundingClientRect().left, row.querySelector("button").getBoundingClientRect().right].map(Math.round).join()));
    expect(new Set(edges).size === 1, `the rows don't line up: ${edges.join(" / ")}`);
    await accessible("Settings → Protected branches");
  });

  await step("protects a branch found by typing, which the sidebar shows, and takes it off again", async () => {
    expect(!(await marked()), "feature/themes is protected to begin with");
    await add.click();
    await picker.getByRole("option", { name: "feature/themes" }).waitFor({ timeout: 5000 });
    expect((await picker.getByRole("option", { name: "main", exact: true }).count()) === 0, "it offers a branch that's protected");
    await accessible("the branches to protect");
    // The list is inside the window, over the rows.
    const [window, over] = [await settings.boundingBox(), await picker.boundingBox()];
    expect(over.x >= window.x && over.x + over.width <= window.x + window.width && over.y + over.height <= window.y + window.height, "the list of branches sticks out of the window");
    await picker.getByRole("combobox").fill("themes");
    await page.keyboard.press("Enter");
    await picker.waitFor({ state: "detached", timeout: 5000 });
    expect((await names()).join() === "main,feature/themes,develop,master", `it lists ${await names()}`);
    // Esc puts away only the list of branches.
    await add.click();
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "detached", timeout: 5000 });
    expect(await settings.isVisible(), "Esc closed the settings");
    await close();
    // Marked in the sidebar, where it can't be deleted from its menu.
    expect(await marked(), "the sidebar doesn't show it as protected");
    await themes.click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Rename, protect or delete" }).click();
    const remove = page.locator(".menu-item", { hasText: "Delete feature/themes (protected)" });
    await remove.waitFor({ timeout: 5000 });
    expect(await remove.isDisabled(), "a protected branch can be deleted");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.locator(".context-menu").first().waitFor({ state: "detached", timeout: 5000 });
    // It's kept, and taken off with its ×.
    await openPage();
    await settings.getByRole("button", { name: "Unprotect feature/themes" }).click();
    expect((await names()).join() === "main,develop,master", `it lists ${await names()}`);
    await close();
    expect(!(await marked()), "the sidebar still shows it as protected");
  });

  await step("protects a name no branch has yet", async () => {
    await openPage();
    await add.click();
    await picker.getByRole("combobox").fill("release/2.0");
    await picker.getByRole("option", { name: "Protect release/2.0" }).click();
    await list.getByRole("listitem").filter({ hasText: "release/2.0" }).getByText("Not in this repository").waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Unprotect release/2.0" }).click();
    expect((await names()).join() === "main,develop,master", `it lists ${await names()}`);
    await close();
  });
}
