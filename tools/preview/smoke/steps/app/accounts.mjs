// The smoke test's app steps, continued: signing in to GitHub, GitLab, Codeberg and other Forgejo servers, and Bitbucket, and a second GitHub account.

/** Runs after `app.mjs`'s first steps, on the same window and demos. */
export default async function ({ page, step, accessible, expect, toast, dismissToast }) {
  await step("signs in to GitHub with a token, from its page under Accounts", async () => {
    await page.evaluate(() => (window.__PREVIEW__.github = { account: null }));
    await page.keyboard.press("Control+Comma");
    await page.getByRole("tab", { name: "Accounts" }).click();
    // Accounts lists the sites, each with whether you're signed in, and opens its page.
    const overview = page.getByRole("button", { name: /^GitHub / });
    await overview.getByText("Not signed in.").waitFor({ timeout: 5000 });
    await overview.click();
    await page.locator(".settings-panel-parent", { hasText: "Accounts" }).waitFor();
    await page.locator(".settings-row", { hasText: "GitHub" }).getByRole("button", { name: "Sign in…" }).click();
    await page.getByPlaceholder(/ghp_/).fill("ghp_example");
    await page.locator(".dialog").getByRole("button", { name: "Sign in", exact: true }).click();
    const text = await toast();
    expect(text.includes("Signed in to GitHub as maya-chen"), `toast "${text}"`);
    await page.getByText("Signed in as maya-chen").waitFor({ timeout: 5000 });
    // Back on Accounts, its row says so.
    await page.locator(".settings-panel-parent", { hasText: "Accounts" }).click();
    await page.getByRole("button", { name: /^GitHub / }).getByText(/^Signed in as maya-chen\b/).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await dismissToast();
  });

  await step("signs in to GitLab with a token, on a company's server", async () => {
    await page.evaluate(() => (window.__PREVIEW__.gitlab = { account: null }));
    await page.keyboard.press("Control+Comma");
    await page.getByRole("tab", { name: "GitLab", exact: true }).click();
    await page.locator(".settings-row", { hasText: "GitLab" }).getByRole("button", { name: "Sign in…" }).click();
    const dialog = page.locator(".dialog", { hasText: "Sign in to GitLab" });
    await dialog.getByPlaceholder(/your company's/).fill("https://GitLab.example.com/");
    await dialog.getByPlaceholder("glpat-…").fill("glpat-example");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    const text = await toast();
    expect(text.includes("Signed in to gitlab.example.com as maya.chen"), `toast "${text}"`);
    await page.getByText("Signed in as maya.chen").waitFor({ timeout: 5000 });
    await page.locator(".settings-row", { hasText: "GitLab (gitlab.example.com)" }).waitFor();
    await page.keyboard.press("Escape");
    await dismissToast();
  });

  await step("signs in to Codeberg and another server, and out of it", async () => {
    await page.evaluate(() => (window.__PREVIEW__.forgejo = { accounts: {} }));
    await page.keyboard.press("Control+Comma");
    await page.getByRole("tab", { name: "Accounts" }).click();
    await page.locator(".settings-page-row", { hasText: "Codeberg, Forgejo and Gitea" }).click();
    const panel = page.locator(".settings-panel");
    await panel.getByText("Codeberg, and any other server running Forgejo or Gitea.").waitFor({ timeout: 5000 });
    // Codeberg is always there to sign in to.
    await page.locator(".settings-row", { hasText: "Codeberg" }).getByRole("button", { name: "Sign in…" }).click();
    let dialog = page.locator(".dialog", { hasText: "Sign in to Codeberg" });
    const make = dialog.getByRole("button", { name: "Make a token on Codeberg" });
    expect((await make.getAttribute("data-url")) === "https://codeberg.org/user/settings/applications", `the token page is ${await make.getAttribute("data-url")}`);
    expect((await dialog.getByLabel("Server").count()) === 0, "Codeberg's sign-in asks which server");
    await dialog.getByLabel("Access token").fill("bad");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    await dialog.getByText("Codeberg didn't accept that token.").waitFor({ timeout: 5000 });
    await dialog.getByLabel("Access token").fill("forgejo-token");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    let text = await toast();
    expect(text.includes("Signed in to Codeberg as maya"), `toast "${text}"`);
    await page.locator(".settings-row", { hasText: "Codeberg" }).getByText("Signed in as maya (Maya Chen).").waitFor({ timeout: 5000 });
    await dismissToast();

    // Another server: typed, checked, then listed under Codeberg.
    await page.locator(".settings-row", { hasText: "Another server" }).getByRole("button", { name: "Add…" }).click();
    dialog = page.locator(".dialog", { hasText: "Sign in to a Forgejo or Gitea server" });
    await dialog.getByLabel("Server").fill("nothing.example");
    await dialog.getByLabel("Access token").fill("forgejo-token");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    await dialog.getByText("nothing.example doesn't answer as a Forgejo or Gitea server does").waitFor({ timeout: 5000 });
    await dialog.getByLabel("Server").fill("https://Git.Studio.example/");
    expect((await dialog.getByRole("button", { name: "Make a token on git.studio.example" }).getAttribute("data-url")) === "https://git.studio.example/user/settings/applications", "the token page isn't the server's");
    await accessible("the Forgejo sign-in");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    text = await toast();
    expect(text.includes("Signed in to git.studio.example as maya"), `toast "${text}"`);
    const server = page.locator(".settings-row", { hasText: "git.studio.example" });
    await server.getByText("Signed in as maya (Maya Chen).").waitFor({ timeout: 5000 });
    await dismissToast();
    await accessible("Settings → Codeberg, Forgejo and Gitea");

    // Accounts says where you're signed in.
    await page.locator(".settings-panel-parent", { hasText: "Accounts" }).click();
    await page.locator(".settings-page-row", { hasText: "Codeberg, Forgejo and Gitea" }).getByText("Signed in on Codeberg and git.studio.example.").waitFor({ timeout: 5000 });
    await accessible("Settings → Accounts");

    // Signing out of a server other than Codeberg forgets it.
    await page.getByRole("tab", { name: "Codeberg, Forgejo and Gitea" }).click();
    await server.getByRole("button", { name: "Sign out" }).click();
    text = await toast();
    expect(text.includes("Signed out of git.studio.example"), `toast "${text}"`);
    await server.waitFor({ state: "detached", timeout: 5000 });
    await page.locator(".settings-row", { hasText: "Codeberg" }).getByText("Signed in as maya (Maya Chen).").waitFor();
    await page.keyboard.press("Escape");
    await dismissToast();
  });

  await step("signs in to Bitbucket with an email and an API token, and out of it", async () => {
    await page.evaluate(() => (window.__PREVIEW__.bitbucket = { account: null }));
    await page.keyboard.press("Control+Comma");
    await page.getByRole("tab", { name: "Accounts" }).click();
    const overview = page.locator(".settings-page-row", { hasText: "Bitbucket" });
    await overview.getByText("Not signed in.").waitFor({ timeout: 5000 });
    await overview.click();
    const row = page.locator(".settings-row", { hasText: "Bitbucket" });
    await row.getByRole("button", { name: "Sign in…" }).click();
    let dialog = page.locator(".dialog", { hasText: "Sign in to Bitbucket" });
    // Where to make a token, and the scopes it needs.
    const make = dialog.getByRole("button", { name: "Make an API token" });
    expect((await make.getAttribute("data-url")) === "https://id.atlassian.com/manage-profile/security/api-tokens", `the token page is ${await make.getAttribute("data-url")}`);
    expect((await dialog.locator(".token-scopes li").count()) === 8, "the scopes aren't all listed");
    // Running a pipeline again needs its own scope.
    await dialog.locator(".token-scopes li", { hasText: "write:pipeline:bitbucket" }).waitFor({ timeout: 5000 });
    await dialog.getByLabel("Atlassian account email").fill("maya@example.com");
    await dialog.getByLabel("API token").fill("bad");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    await dialog.getByText("Bitbucket didn't accept that email and token.").waitFor({ timeout: 5000 });
    await accessible("the Bitbucket sign-in");
    // Git Credential Manager didn't keep it for git: that stays on screen until read.
    await dialog.getByLabel("API token").fill("ATATT3x-example-gcm");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    dialog = page.locator(".dialog", { hasText: "Signed in to Bitbucket as maya-chen" });
    await dialog.getByText("credential.bitbucketValidateStoredCredentials false").waitFor({ timeout: 5000 });
    await dialog.getByRole("button", { name: "Done" }).click();
    let text = await toast();
    expect(text.includes("Signed in to Bitbucket as maya-chen"), `toast "${text}"`);
    await row.getByText("Signed in as maya-chen (Maya Chen).").waitFor({ timeout: 5000 });
    await dismissToast();
    await row.getByRole("button", { name: "Sign out" }).click();
    text = await toast();
    expect(text.includes("Signed out of Bitbucket"), `toast "${text}"`);
    await row.getByRole("button", { name: "Sign in…" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await dismissToast();
  });

  await step("signs in to a second GitHub account, and switches the repository's from the status bar", async () => {
    await page.evaluate(() => {
      window.__PREVIEW__.github = { account: { login: "maya-chen", name: "Maya Chen" } };
      // Only the work account can see the repository.
      window.__PREVIEW__.repoAccount = {
        forge: "github",
        site: "GitHub",
        host: "github.com",
        name: "acme-studio/notebook",
        user: "maya-chen",
        chosenBy: "default",
        access: { "maya-chen": "none", "maya-acme": "push" },
      };
    });
    await page.keyboard.press("Control+Comma");
    await page.getByRole("tab", { name: "GitHub", exact: true }).click();
    await page.getByText("Signed in as maya-chen (Maya Chen).").waitFor({ timeout: 5000 });
    // One account: nothing about it in the status bar.
    expect((await page.locator(".status-bar .status-account").count()) === 0, "the status bar shows the only account");
    await page.locator(".settings-row", { hasText: "Another account" }).getByRole("button", { name: "Add…" }).click();
    const dialog = page.locator(".dialog", { hasText: "Sign in to another GitHub account" });
    await dialog.getByText("Your other GitHub account stays signed in.").waitFor({ timeout: 5000 });
    await dialog.getByPlaceholder(/ghp_/).fill("ghp_work");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    let text = await toast();
    expect(text.includes("Signed in to GitHub as maya-acme"), `toast "${text}"`);
    // Both are listed, the first still the one git uses by default.
    await page.getByText(/^Signed in as maya-chen \(Maya Chen\)\. Git uses it unless a repository chooses another\./).waitFor({ timeout: 5000 });
    await page.getByText(/^Also signed in as maya-acme/).waitFor({ timeout: 5000 });
    await accessible("Settings → GitHub with two accounts");
    await page.keyboard.press("Escape");
    await dismissToast();

    // The repository's account, in the status bar: a click says what each may do there.
    const chip = page.locator(".status-bar .status-account");
    await chip.filter({ hasText: "maya-chen" }).waitFor({ timeout: 5000 });
    await chip.click();
    const menu = page.locator(".context-menu");
    await menu.locator(".menu-item", { hasText: "maya-acme" }).getByText("Can push to acme-studio/notebook").waitFor({ timeout: 5000 });
    await menu.locator(".menu-item", { hasText: "maya-chen" }).getByText("Can't see this repository").waitFor();
    await menu.locator(".menu-item", { hasText: "Sign in to another GitHub account…" }).waitFor();
    await accessible("the account menu", page, { within: ".context-menu" });
    await menu.locator(".menu-item", { hasText: "maya-acme" }).click();
    text = await toast();
    expect(text.includes("acme-studio/notebook now uses your GitHub account maya-acme"), `toast "${text}"`);
    await chip.filter({ hasText: "maya-acme" }).waitFor({ timeout: 5000 });
    await dismissToast();

    // Signed out of the work account, which the repository still uses: the chip stays, to
    // switch back. With the one account left, it goes.
    await page.keyboard.press("Control+Comma");
    await page.getByRole("tab", { name: "GitHub", exact: true }).click();
    await page.getByRole("button", { name: "Sign out of maya-acme" }).click();
    text = await toast();
    expect(text.includes("Signed out of GitHub as maya-acme"), `toast "${text}"`);
    await page.getByText(/^Also signed in as maya-acme/).waitFor({ state: "detached", timeout: 5000 });
    await page.keyboard.press("Escape");
    await dismissToast();
    await chip.filter({ hasText: "maya-acme" }).click();
    await menu.locator(".menu-item", { hasText: "maya-acme" }).getByText(/^Not signed in here/).waitFor({ timeout: 5000 });
    await menu.locator(".menu-item", { hasText: "maya-chen" }).click();
    await chip.waitFor({ state: "detached", timeout: 5000 });
    await dismissToast();
    await page.evaluate(() => delete window.__PREVIEW__.repoAccount);
  });
}
