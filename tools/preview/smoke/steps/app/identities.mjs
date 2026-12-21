// The smoke test's app steps, continued: SSH keys, who you commit as in a repository, signing commits with GPG, and Work and Personal identities.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { demoEnv } from "../../../demo.mjs";
import { removeFolder, tempFolder } from "../../folders.mjs";

/** Runs after `app/accounts.mjs`, on the same window and demos. */
export default async function ({ page, demos, step, accessible, expect, toast, dismissToast, row }) {
  await step("lists your SSH keys in Settings, the public key shown only when asked", async () => {
    await page.keyboard.press("Control+,");
    await page.locator(".settings-nav [role=tab]", { hasText: "SSH keys" }).click();
    const card = page.locator(".ssh-key", { hasText: "id_ed25519" });
    await card.waitFor({ timeout: 10_000 });
    expect((await card.innerText()).includes("Ed25519 · maya@studio-laptop"), await card.innerText());
    expect((await card.locator(".ssh-key-fingerprint").innerText()).startsWith("SHA256:"), "no fingerprint");
    // The key itself is hidden until the eye button shows it.
    expect((await card.locator(".ssh-key-public").count()) === 0, "the public key showed before it was asked for");
    await card.getByRole("button", { name: "Show the public key" }).click();
    await card.locator(".ssh-key-public", { hasText: "ssh-ed25519 AAAAC3" }).waitFor({ timeout: 5000 });
    await accessible("Settings → SSH keys");
    await card.getByRole("button", { name: "Hide the public key" }).click();
    await card.locator(".ssh-key-public").waitFor({ state: "detached", timeout: 5000 });
    // Making a new key starts with a name that isn't taken.
    await page.getByRole("button", { name: "Make a new key…" }).click();
    expect((await page.getByLabel("The new key's name").inputValue()) === "id_ed25519_tributary", "the new key's name is one already taken");
    await page.keyboard.press("Escape");
    await page.locator(".settings-window").waitFor({ state: "detached", timeout: 5000 });
  });

  await step("sets who you commit as in one repository, from its tab's menu", async () => {
    await page.locator(".tab", { hasText: "notebook" }).first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Repository Settings…" }).click();
    const dialog = page.locator(".dialog", { hasText: "Settings for notebook" });
    await dialog.waitFor({ timeout: 10_000 });
    await dialog.getByLabel("Name for commits in this repository").fill("Maya Chen");
    await dialog.getByLabel("Email for commits in this repository").fill("maya@work.example.com");
    // "Save" when the repository already has a name and email of its own (the demos do).
    await dialog.getByRole("button", { name: /^(Save|Use for this repository)$/ }).click();
    await dialog.getByText("Here you commit as Maya Chen <maya@work.example.com>").waitFor({ timeout: 10_000 });
    await dialog.getByRole("tab", { name: "Branches" }).click();
    await dialog.getByText("Protected branches").waitFor();
    // The notebook doesn't use Git LFS: it can start here.
    await dialog.getByRole("tab", { name: "Git LFS" }).click();
    const lfsInstalled = (await dialog.getByText("Git LFS isn't installed").count()) === 0;
    if (lfsInstalled) {
      await dialog.getByRole("button", { name: "Store *.psd files with Git LFS" }).click();
      await dialog.locator(".name-chip", { hasText: "*.psd" }).waitFor({ timeout: 10_000 });
      await dialog.getByRole("button", { name: "Remove *.psd" }).click();
      await dialog.locator(".name-chip", { hasText: "*.psd" }).waitFor({ state: "detached", timeout: 10_000 });
      await dismissToast();
    }
    await dialog.getByRole("button", { name: "Done" }).click();
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    await dismissToast();
    // The toolbar's gear opens it too.
    await page.getByRole("button", { name: "Repository settings" }).click();
    await dialog.waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    // The app's own Settings don't have it any more.
    await page.keyboard.press("Control+,");
    const settings = page.locator(".dialog", { hasText: "Settings" }).first();
    await settings.waitFor();
    expect((await settings.getByRole("tab", { name: /This repository/ }).count()) === 0, "Settings still has This repository");
    await page.keyboard.press("Escape");
  });

  await step("signs commits with a GPG key set for the repository, and shows them verified", async () => {
    const gpg = spawnSync("gpg", ["--version"]);
    if (gpg.error || gpg.status !== 0) {
      console.log("    (skipped: GPG isn't installed)");
      return;
    }
    // A throwaway key, in a short folder (GPG's agent puts its socket there), used through gpg.program.
    const home = tempFolder("trg");
    chmodSync(home, 0o700);
    const made = spawnSync("gpg", ["--batch", "--pinentry-mode", "loopback", "--passphrase", "", "--quick-gen-key", "Maya Chen <maya@example.com>", "ed25519", "sign", "never"], {
      env: { ...process.env, GNUPGHOME: home },
    });
    expect(made.status === 0, `GPG couldn't make a key: ${made.stderr}`);
    const wrapper = join(home, "gpg.sh");
    writeFileSync(wrapper, `#!/bin/sh\nGNUPGHOME='${home}' exec gpg "$@"\n`, { mode: 0o755 });
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env: { ...process.env, ...demoEnv(demos) } }).trim();
    git("config", "gpg.program", wrapper);
    try {
      await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
      await row("Prepare the 0.3 release notes").waitFor({ timeout: 10_000 });
      await page.getByRole("button", { name: "Repository settings" }).click();
      const dialog = page.locator(".dialog", { hasText: "Settings for notebook" });
      await dialog.getByRole("tab", { name: "Signing" }).click();
      await dialog.getByLabel("How to sign commits in this repository").selectOption("gpg");
      await dialog.getByLabel("Key to sign with").selectOption({ label: "Maya Chen <maya@example.com>" });
      await dialog.getByRole("button", { name: "Use for this repository" }).click();
      await dialog.getByText(/^Commits here are signed with GPG/).waitFor({ timeout: 10_000 });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached", timeout: 5000 });
      await dismissToast();
      git("commit", "-q", "--allow-empty", "-m", "Signed in the smoke test");
      await page.keyboard.press("F5");
      await row("Signed in the smoke test").click();
      const mark = page.locator(".details .signature-mark.good", { hasText: "Verified" });
      await mark.waitFor({ timeout: 10_000 });
      await page.locator(".details .signature-signer", { hasText: "Maya Chen" }).waitFor({ timeout: 5000 });
      // A commit that isn't signed has no mark.
      await row("Prepare the 0.3 release notes").click();
      await page.locator(".details", { hasText: "Prepare the 0.3 release notes" }).waitFor({ timeout: 5000 });
      expect((await page.locator(".details .signature-mark").count()) === 0, "an unsigned commit shows a signature");
    } finally {
      // As it was, for the steps after this one.
      git("reset", "-q", "--soft", "HEAD~1");
      for (const key of ["commit.gpgsign", "gpg.format", "user.signingkey", "gpg.program"]) spawnSync("git", ["-C", demos.notebook, "config", "--local", "--unset", key]);
      spawnSync("gpgconf", ["--kill", "gpg-agent"], { env: { ...process.env, GNUPGHOME: home } });
      removeFolder(home);
      await page.keyboard.press("F5");
    }
  });

  await step("makes Work and Personal identities in Settings, and changes the repository's from the status bar", async () => {
    const git = (...args) => spawnSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8", env: { ...process.env, ...demoEnv(demos) } }).stdout.trim();
    const before = { name: git("config", "--local", "user.name"), email: git("config", "--local", "user.email") };
    git("config", "--local", "user.name", "Maya Chen");
    git("config", "--local", "user.email", "maya@work.example.com");
    // A second SSH key, for work (its private half a stand-in: nothing connects with it).
    const acme = join(demos.sshDir, "id_ed25519_acme");
    writeFileSync(acme, "stand-in private key\n");
    writeFileSync(`${acme}.pub`, "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGxQ4oTTN0iSGKNPhlrkKZHzrqLmVp7HmVi2cQ6HTFxa maya@acme\n");
    const settings = page.locator(".settings-window");
    const editor = page.locator(".identity-dialog");
    const chip = page.locator(".status-bar .status-identity");
    const menu = page.locator(".context-menu");
    try {
      await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
      await row("Prepare the 0.3 release notes").waitFor({ timeout: 10_000 });
      // No identities yet: nothing about them in the status bar.
      expect((await chip.count()) === 0, "the status bar shows an identity before there are any");

      // Accounts says what identities are, and opens them.
      await page.keyboard.press("Control+Comma");
      await page.getByRole("tab", { name: "Accounts" }).click();
      await page.getByRole("button", { name: /^Identities Who you commit and push as/ }).click();
      await settings.getByText(/^An identity is the name and email on your commits/).waitFor({ timeout: 5000 });

      // Saving asks for what's missing.
      await settings.getByRole("button", { name: "Add an identity" }).click();
      await editor.getByRole("heading", { name: "New identity" }).waitFor({ timeout: 5000 });
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.getByText("Give the identity a name, like Work.").waitFor({ timeout: 5000 });
      await editor.getByLabel("Identity name").fill("Work");
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.getByText("Enter the name to put on commits.").waitFor({ timeout: 5000 });
      await editor.getByLabel("Name on commits").fill("Maya Chen");
      await editor.getByLabel("Email on commits").fill("maya at work");
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.getByText(`"maya at work" doesn't look like an email address.`).waitFor({ timeout: 5000 });
      // Work: the address notebook commits with already, signed and pushed with the work key.
      await editor.getByLabel("Email on commits").fill("maya@work.example.com");
      await editor.getByLabel("Sign commits").selectOption({ label: "With the SSH key id_ed25519_acme" });
      await editor.getByLabel("SSH key for pushing").selectOption({ label: "id_ed25519_acme (maya@acme)" });
      await accessible("the identity window", page, { within: ".identity-dialog" });
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.waitFor({ state: "detached", timeout: 5000 });
      let text = await toast();
      expect(text.includes("Added the identity Work"), `toast "${text}"`);
      await settings
        .locator(".settings-row", { hasText: "Work" })
        .getByText("Commits as Maya Chen <maya@work.example.com>, signed with the SSH key id_ed25519_acme. Pushes over SSH with the key id_ed25519_acme.")
        .waitFor({ timeout: 5000 });
      await dismissToast();

      // Personal, never signed. No two identities have the same name.
      await settings.getByRole("button", { name: "Add an identity" }).click();
      await editor.getByLabel("Identity name").fill("work");
      await editor.getByLabel("Name on commits").fill("Maya Chen");
      await editor.getByLabel("Email on commits").fill("maya.chen@example.com");
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.getByText("You already have an identity called work.").waitFor({ timeout: 5000 });
      await editor.getByLabel("Identity name").fill("Personal");
      await editor.getByLabel("Sign commits").selectOption({ label: "Don't sign them" });
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.waitFor({ state: "detached", timeout: 5000 });
      await settings.locator(".settings-row", { hasText: "Personal" }).getByText("Commits as Maya Chen <maya.chen@example.com>, not signed.").waitFor({ timeout: 5000 });
      await page.locator(".settings-panel-parent", { hasText: "Accounts" }).click();
      await page.getByRole("button", { name: /^Identities 2 identities: Work, Personal\./ }).waitFor({ timeout: 5000 });
      await page.getByRole("tab", { name: "Identities" }).click();
      await accessible("Settings → Identities");
      await page.keyboard.press("Escape");
      await settings.waitFor({ state: "detached", timeout: 5000 });
      await dismissToast();

      // The status bar knows notebook commits as Work (its email), and changes it.
      await chip.filter({ hasText: "Work" }).waitFor({ timeout: 5000 });
      expect((await chip.getAttribute("title")).startsWith("This repository uses your Work identity"), await chip.getAttribute("title"));
      await chip.click();
      await menu.locator(".menu-item", { hasText: "Work" }).getByText("maya@work.example.com").waitFor({ timeout: 5000 });
      await menu.locator(".menu-item", { hasText: "Personal" }).getByText("maya.chen@example.com").waitFor();
      await menu.locator(".menu-item", { hasText: "New identity…" }).waitFor();
      await menu.locator(".menu-item", { hasText: "Manage identities…" }).waitFor();
      await accessible("the identity menu", page, { within: ".context-menu" });
      await menu.locator(".menu-item", { hasText: "Personal" }).click();
      text = await toast();
      expect(text === "Commits here are made as Personal (maya.chen@example.com)", `toast "${text}"`);
      await chip.filter({ hasText: "Personal" }).waitFor({ timeout: 5000 });
      expect(git("config", "--local", "user.email") === "maya.chen@example.com", "notebook's email didn't change");
      expect(git("config", "--local", "commit.gpgsign") === "false", "notebook's commits are still signed");
      expect(git("config", "--local", "core.sshCommand") === "", "notebook still pushes with the work key");
      await dismissToast();

      // Back to Work: its key signs and pushes.
      await chip.click();
      await menu.locator(".menu-item", { hasText: "Work" }).click();
      await chip.filter({ hasText: "Work" }).waitFor({ timeout: 5000 });
      expect(git("config", "--local", "gpg.format") === "ssh", "notebook doesn't sign with SSH");
      expect(git("config", "--local", "user.signingkey") === `${acme}.pub`, `notebook signs with ${git("config", "--local", "user.signingkey")}`);
      const ssh = git("config", "--local", "core.sshCommand");
      expect(ssh === `ssh -i '${acme.replaceAll("\\", "/")}' -o IdentitiesOnly=yes`, `notebook pushes with "${ssh}"`);
      await dismissToast();

      // Repository settings say which, and change it too.
      await page.getByRole("button", { name: "Repository settings" }).click();
      const dialog = page.locator(".dialog", { hasText: "Settings for notebook" });
      await dialog.getByText("This repository uses your Work identity").waitFor({ timeout: 10_000 });
      await dialog.getByLabel("Identity for this repository").selectOption({ label: "Personal" });
      await dialog.getByText("This repository uses your Personal identity").waitFor({ timeout: 10_000 });
      await dialog.getByRole("tab", { name: "Signing" }).click();
      await dialog.getByText("Commits here aren't signed").waitFor({ timeout: 10_000 });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached", timeout: 5000 });
      await chip.filter({ hasText: "Personal" }).waitFor({ timeout: 5000 });
      await dismissToast();

      // A change to an identity reaches the repositories that use it.
      await chip.click();
      await menu.locator(".menu-item", { hasText: "Manage identities…" }).click();
      await settings.getByText(/^An identity is the name and email on your commits/).waitFor({ timeout: 5000 });
      await settings.getByRole("button", { name: "Edit the identity Personal" }).click();
      await editor.getByRole("heading", { name: "Edit identity" }).waitFor({ timeout: 5000 });
      await editor.getByLabel("Email on commits").fill("maya@home.example.com");
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      text = await toast();
      expect(text === "Saved Personal. 1 repository using it was updated too.", `toast "${text}"`);
      expect(git("config", "--local", "user.email") === "maya@home.example.com", "notebook's email didn't follow the identity");
      await page.keyboard.press("Escape");
      await settings.waitFor({ state: "detached", timeout: 5000 });
      await chip.filter({ hasText: "Personal" }).waitFor({ timeout: 5000 });
      await dismissToast();

      // A new identity from the status bar starts from what notebook commits as, and is used there.
      await chip.click();
      await menu.locator(".menu-item", { hasText: "New identity…" }).click();
      await editor.getByRole("heading", { name: "New identity" }).waitFor({ timeout: 5000 });
      expect((await editor.getByLabel("Email on commits").inputValue()) === "maya@home.example.com", "the new identity didn't start from notebook's email");
      await editor.getByLabel("Identity name").fill("Client");
      await editor.getByLabel("Email on commits").fill("maya@client.example.com");
      await editor.getByRole("button", { name: "Save and use in notebook" }).click();
      await chip.filter({ hasText: "Client" }).waitFor({ timeout: 5000 });
      expect(git("config", "--local", "user.email") === "maya@client.example.com", "notebook doesn't use the new identity");
      await dismissToast();

      // Removing identities leaves the repository's settings as they are; with none left, the chip goes.
      await page.keyboard.press("Control+Comma");
      await page.getByRole("tab", { name: "Identities" }).click();
      for (const label of ["Client", "Personal", "Work"]) {
        await settings.getByRole("button", { name: `Edit the identity ${label}` }).click();
        await editor.getByRole("button", { name: "Remove" }).click();
        await editor.waitFor({ state: "detached", timeout: 5000 });
        await settings.getByRole("button", { name: `Edit the identity ${label}` }).waitFor({ state: "detached", timeout: 5000 });
      }
      await page.keyboard.press("Escape");
      await chip.waitFor({ state: "detached", timeout: 5000 });
      expect(git("config", "--local", "user.email") === "maya@client.example.com", "removing the identity changed notebook");
      await dismissToast();
    } finally {
      // As it was, for the steps after this one.
      for (const key of ["commit.gpgsign", "gpg.format", "user.signingkey", "core.sshCommand"]) git("config", "--local", "--unset", key);
      for (const [key, value] of [["user.name", before.name], ["user.email", before.email]]) {
        if (value) git("config", "--local", key, value);
        else git("config", "--local", "--unset", key);
      }
      rmSync(acme, { force: true });
      rmSync(`${acme}.pub`, { force: true });
    }
  });
}
