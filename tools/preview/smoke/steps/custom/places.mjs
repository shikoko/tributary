// The smoke test's custom command steps, continued: the toolbar's Open menu (a file opened with its
// own app, a web page), a command put in a branch's menu itself (Custom commands kept last, a long
// one cut short), and a program's arguments in boxes of their own (changed, added, filled in from
// { }, moved by dragging or the arrow keys, taken out).
import { settled } from "./kit.mjs";

/** Runs after `custom/saved.mjs`, on the same window and demos. */
export default async function ({ page, step, accessible, expect, dismissToast }, { git, menu, submenu, counting, run, settings, next, heading, openSettings, closeSettings, make }) {
  await step("opens a file with its own app, and a web page in the browser, from the toolbar's Open menu", async () => {
    await page.context().route("https://example.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Example</title>" }));
    await openSettings();
    const list = page.locator(".settings");
    // A file.
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await settings.getByRole("radio", { name: /^Open a file/ }).click();
    await settings.getByRole("list", { name: "Steps" }).getByText("What it opens").waitFor({ timeout: 5000 });
    await next();
    await heading("Which file should it open?");
    await next();
    await settings.getByRole("alert").filter({ hasText: "Choose the file it opens." }).waitFor({ timeout: 5000 });
    const file = settings.getByRole("combobox", { name: "File" });
    await file.fill("no-such-file.md");
    await settings.getByRole("button", { name: "Try it" }).click();
    await settings.getByRole("alert").filter({ hasText: "no-such-file.md isn't there." }).waitFor({ timeout: 5000 });
    await file.fill("README.md");
    await settings.locator(".setup-preview", { hasText: "README.md" }).getByText("in the repository's folder").waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Try it" }).click();
    await settings.getByRole("status").filter({ hasText: "Opened README.md" }).waitFor({ timeout: 5000 });
    await accessible("a custom command that opens a file");
    await next();
    await settings.getByRole("checkbox", { name: /^The command palette/ }).uncheck();
    await settings.getByRole("checkbox", { name: /^The toolbar's Open menu/ }).check();
    await next();
    // Named after what it opens, ready to keep or change; nothing to say about how it runs.
    expect((await settings.getByRole("textbox", { name: "Name" }).inputValue()) === "Open README.md", "it isn't named after the file");
    expect((await settings.getByRole("combobox", { name: "When it runs" }).count()) === 0, "it asks how a file runs");
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Open README.md" }).waitFor({ timeout: 5000 });
    await list.getByText("In the Open menu.", { exact: true }).waitFor({ timeout: 5000 });

    // A web page, with the branch in its address.
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await settings.getByRole("radio", { name: /^Open a web page/ }).click();
    await next();
    await heading("Which web page should it open?");
    const address = settings.getByRole("combobox", { name: "Address" });
    await address.fill("example.com/tree/");
    await next();
    await settings.getByRole("alert").filter({ hasText: "A web page's address starts with https:// or http://." }).waitFor({ timeout: 5000 });
    await address.fill("https://example.com/tree/");
    await settings.getByRole("button", { name: "Branch {branch}" }).click();
    expect((await address.inputValue()) === "https://example.com/tree/{branch}", `the address is ${await address.inputValue()}`);
    await settings.locator(".setup-preview", { hasText: "example.com" }).locator(".setup-filled", { hasText: "{branch}" }).waitFor({ timeout: 5000 });
    await accessible("a custom command that opens a web page");
    await next();
    await settings.getByRole("checkbox", { name: /^The command palette/ }).uncheck();
    await settings.getByRole("checkbox", { name: /^The toolbar's Open menu/ }).check();
    await next();
    expect((await settings.getByRole("textbox", { name: "Name" }).inputValue()) === "Open example.com", "it isn't named after the site");
    await settings.getByRole("checkbox", { name: /^Ask before it opens/ }).uncheck();
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Open example.com" }).waitFor({ timeout: 5000 });
    await list.getByText("In the Open menu. Opens without asking.").waitFor({ timeout: 5000 });
    await closeSettings();

    // From the Open menu: the file asks first, then opens with its app.
    await page.getByRole("button", { name: "Open the repository elsewhere" }).click();
    await menu.getByRole("menuitem", { name: "Open README.md" }).click();
    const ask = page.getByRole("alertdialog", { name: "Open README.md?" });
    await ask.getByText("Tributary will open this file with its app:").waitFor({ timeout: 5000 });
    await ask.locator(".custom-line", { hasText: "README.md" }).waitFor({ timeout: 5000 });
    await accessible("asking before a custom command opens a file");
    await ask.getByRole("button", { name: "Open" }).click();
    await page.locator(".toast", { hasText: "Opened README.md" }).waitFor({ timeout: 5000 });
    await dismissToast();
    // The page opens straight away, filled in.
    await page.getByRole("button", { name: "Open the repository elsewhere" }).click();
    const popup = page.waitForEvent("popup", { timeout: 5000 });
    await menu.getByRole("menuitem", { name: "Open example.com" }).click();
    const opened = await popup;
    await opened.waitForURL("https://example.com/tree/main", { timeout: 5000 });
    await opened.close();
  });

  await step("puts a command in a branch's menu itself, keeps Custom commands last, and cuts a long one short with all of it on hover", async () => {
    const themes = git("rev-parse", "feature/themes");
    await page.keyboard.press("Control+,");
    await page.getByRole("alertdialog", { name: "Settings" }).getByRole("tab", { name: "Custom commands", exact: true }).click();
    const list = page.locator(".settings");
    const direct = async () => {
      const inMenu = settings.getByRole("checkbox", { name: "Put it in the menu itself, not under Custom commands" });
      await inMenu.check();
      await accessible("where a custom command is started, in the menu itself");
    };
    await make("Show the branch", 'git log -1 "--format=%H %s" {branch}', { "The command palette": false, "A branch's menu": true }, direct);
    await list.getByText("In the branch menu. In the menu itself, not under Custom commands.").waitFor({ timeout: 5000 });
    await make("List the tags on it", 'git for-each-ref --sort=-creatordate "--format=%(refname:short) %(objectname:short) %(subject)" --contains={sha} refs/tags/', {
      "The command palette": false,
      "A branch's menu": true,
    });
    await closeSettings();

    // Right-clicking a label selects its row and a resting pointer opens its card: from the top left.
    await page.mouse.move(5, 5);
    await page.locator(".commit-row .ref-pill", { hasText: /themes$/ }).first().click({ button: "right" });
    await menu.waitFor({ timeout: 5000 });
    const top = await menu.evaluate((root) =>
      [...root.querySelectorAll(".menu-item")].filter((item) => item.closest(".context-menu") === root).map((item) => ({ text: item.querySelector(".menu-label")?.textContent, title: item.getAttribute("title") })),
    );
    expect(top.at(-1).text === "Custom commands", `the menu ends with ${top.at(-1).text}`);
    const own = top.at(-2);
    expect(own.text === "Show the branch", `before Custom commands is ${own.text}`);
    expect(own.title === 'git log -1 "--format=%H %s" feature/themes', `its title is ${own.title}`);
    await accessible("a branch's menu with a custom command in it");
    await menu.getByRole("menuitem", { name: "Custom commands" }).hover();
    const long = submenu.getByRole("menuitem", { name: /^List the tags on it/ });
    await long.waitFor({ timeout: 5000 });
    expect(!(await submenu.getByRole("menuitem", { name: /^Show the branch/ }).count()), "the one in the menu itself is under Custom commands too");
    const shown = (await long.locator(".menu-detail").textContent()) ?? "";
    expect(shown.includes(" … ") && shown.length <= 64, `under its name: ${shown}`);
    expect(shown.startsWith("git for-each-ref") && shown.endsWith("refs/tags/"), `under its name: ${shown}`);
    const whole = (await long.getAttribute("title")) ?? "";
    expect(whole.includes(`--contains=${themes}`), `on hover: ${whole}`);
    // The menu stays narrow.
    const width = await submenu.evaluate((element) => element.getBoundingClientRect().width);
    expect(width < 520, `Custom commands is ${width}px wide`);
    await accessible("a long custom command cut short");

    // It runs from the menu itself.
    await menu.getByRole("menuitem", { name: "Show the branch", exact: true }).click();
    const ask = page.getByRole("alertdialog", { name: "Show the branch?" });
    await ask.locator(".custom-line", { hasText: 'git log -1 "--format=%H %s" feature/themes' }).waitFor({ timeout: 5000 });
    await ask.getByRole("button", { name: "Run" }).click();
    await run("Show the branch").locator(".activity-output pre", { hasText: themes }).waitFor({ timeout: 15_000 });
  });

  await step("puts a program's arguments in boxes to change, move, fill in and take out, and the line follows", async () => {
    await openSettings();
    await settings.getByRole("button", { name: "Add a custom command" }).click();
    await heading("What should it do?");
    await next();
    // The remotes' addresses (for {remote}) are read once for the page, not again each time
    // the window is drawn: reading them runs git, which the Activity panel lists, which draws it.
    const reads = counting("remotes");
    await page.waitForTimeout(1500);
    const read = reads();
    expect(read <= 1, `it read the remotes ${read} times in 1.5 seconds`);
    const line = settings.getByRole("combobox", { name: "Command line" });
    await line.fill("git log -1 --format=%s");
    const boxes = settings.getByRole("list", { name: "Arguments" });
    const box = (number) => boxes.getByRole("textbox", { name: `Argument ${number}`, exact: true });
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    const is = async (want) => {
      await settled(line, want);
      const now = await line.inputValue();
      expect(now === want, `the line is ${now}, not ${want}`);
    };
    await box(3).waitFor({ timeout: 5000 });
    expect((await box(1).inputValue()) === "log", `the first box is ${await box(1).inputValue()}`);
    // Changed in its box.
    await box(2).fill("-2");
    await is("git log -2 --format=%s");
    // One more at the end, and Enter makes another after it.
    await settings.getByRole("button", { name: "Add an argument" }).click();
    await page.keyboard.type("--no-merges");
    await is("git log -2 --format=%s --no-merges");
    await page.keyboard.press("Enter");
    expect((await focused()) === "Argument 5", `Enter put the focus on ${await focused()}`);
    // A value from its { } menu, with what it fills in as here. Pressing { } leaves the focus in
    // the new box, which goes once the focus leaves its row: on a Mac, a click doesn't focus a
    // button (mac-focus.mjs does the same on other systems).
    const put = await settings.getByRole("button", { name: "Put a value in argument 5" }).boundingBox();
    await page.mouse.move(put.x + put.width / 2, put.y + put.height / 2);
    await page.mouse.down();
    expect((await focused()) === "Argument 5", `pressing { } put the focus on ${await focused()}`);
    await page.mouse.up();
    const values = settings.getByRole("menu", { name: "Put a value in argument 5" });
    await values.waitFor({ timeout: 5000 });
    expect((await values.getByRole("menuitem").count()) === 6, `${await values.getByRole("menuitem").count()} values offered`);
    await accessible("the values an argument's { } menu puts in");
    await values.getByRole("menuitem", { name: "Branch {branch}" }).click();
    await values.waitFor({ state: "detached", timeout: 5000 });
    await is("git log -2 --format=%s --no-merges {branch}");
    // Not filled in: it's for every repository so far.
    expect((await boxes.locator(".setup-arg-fills").count()) === 0, "it fills in the open repository's values");
    // Escape closes the menu, not Settings.
    await settings.getByRole("button", { name: "Put a value in argument 1" }).click();
    await settings.getByRole("menu", { name: "Put a value in argument 1" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await settings.getByRole("menu").waitFor({ state: "detached", timeout: 5000 });
    expect(await settings.isVisible(), "Escape closed Settings");
    // Its { } closes it again, with the focus on { }.
    await settings.getByRole("button", { name: "Put a value in argument 1" }).click();
    await settings.getByRole("menu", { name: "Put a value in argument 1" }).waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Put a value in argument 1" }).click();
    await settings.getByRole("menu").waitFor({ state: "detached", timeout: 5000 });
    expect((await focused()) === "Put a value in argument 1", `closing the menu put the focus on ${await focused()}`);
    // Moved with the arrow keys on its handle, which keeps the focus.
    await settings.getByRole("button", { name: "Move argument 5" }).focus();
    await page.keyboard.press("ArrowUp");
    await is("git log -2 --format=%s {branch} --no-merges");
    expect((await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Move argument 4", "the handle lost the focus");
    // Dragged by its handle, to the top.
    const grip = await settings.getByRole("button", { name: "Move argument 5" }).boundingBox();
    const top = await boxes.getByRole("listitem").first().boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    for (let at = 1; at <= 8; at++) await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - ((grip.y - top.y + 4) * at) / 8);
    await page.mouse.up();
    await is("git --no-merges log -2 --format=%s {branch}");
    // Taken out.
    await settings.getByRole("button", { name: "Take out argument 1" }).click();
    await is("git log -2 --format=%s {branch}");
    expect((await boxes.getByRole("listitem").count()) === 4, `${await boxes.getByRole("listitem").count()} boxes`);
    await accessible("a program's arguments, each in a box");
    // One emptied and taken out goes alone, not with the one after it.
    await box(2).fill("");
    await is('git log "" --format=%s {branch}');
    await settings.getByRole("button", { name: "Take out argument 2" }).click();
    await is("git log --format=%s {branch}");
    expect((await focused()) === "Argument 2", `taking one out put the focus on ${await focused()}`);
    // A new one taken out before anything's typed in it: the focus goes to the one before.
    await settings.getByRole("button", { name: "Add an argument" }).click();
    await box(4).waitFor({ timeout: 5000 });
    await settings.getByRole("button", { name: "Take out argument 4" }).click();
    await box(4).waitFor({ state: "detached", timeout: 5000 });
    expect((await focused()) === "Argument 3", `taking out the new one put the focus on ${await focused()}`);
    await is("git log --format=%s {branch}");
    // Typed in the line, the boxes follow.
    await line.fill('git log "--format=%h %s"');
    expect((await box(2).inputValue()) === "--format=%h %s", `the second box is ${await box(2).inputValue()}`);
    expect((await boxes.getByRole("listitem").count()) === 2, "the boxes didn't follow the line");
    // A saved one's summary only shows them.
    await next();
    await next();
    await settings.getByRole("textbox", { name: "Name" }).fill("Last commits");
    await settings.getByRole("button", { name: "Save" }).click();
    await page.locator(".toast", { hasText: "Added the custom command Last commits" }).waitFor({ timeout: 5000 });
    await dismissToast();
    await settings.getByRole("button", { name: "Edit the custom command Last commits" }).click();
    await heading("Last commits");
    await settings.getByText("With these 2 arguments").waitFor({ timeout: 5000 });
    expect((await settings.getByRole("list", { name: "Arguments" }).count()) === 0, "the summary has boxes to change");
    await settings.locator(".setup-back").click();
    await closeSettings();
  });
}
