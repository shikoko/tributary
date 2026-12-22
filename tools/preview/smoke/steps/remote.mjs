// The smoke test: Pushing tags and branches, updating a branch you're not on, a fetch during the background one, syncing and force pushing, a remote branch renamed, asking for an SSH key's passphrase, and settings in a repository.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import sync from "./remote/sync.mjs";
import turns from "./remote/turns.mjs";

export default async function (context) {
  const { page, demos, folder, step, expect, accessible, dismissToast, openNotebook } = context;
  await openNotebook();

  await step("pushes the tags origin doesn't have, with those on commits it has ticked", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" });
    const remoteTags = () =>
      git("ls-remote", "--tags", "--refs", "origin")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split("refs/tags/")[1])
        .sort();
    // origin has none of the demo's tags. A release tag on a commit origin has (as v0.1.0 and
    // v0.2.0 are), and one on main's last commit, which origin hasn't got.
    git("tag", "v0.3.0", "origin/main");
    git("tag", "try-webdav", "main");
    const dialog = page.locator(".dialog", { hasText: "Push tags to origin" });
    const tagRow = (name) => dialog.locator(".prune-row", { has: page.locator(".ref-name", { hasText: new RegExp(`^${name}$`) }) });
    const open = async () => {
      await page.getByRole("button", { name: "More push options" }).click();
      await page.locator(".menu-item", { hasText: "Push tags…" }).click();
      await dialog.waitFor({ timeout: 10_000 });
    };
    try {
      await open();
      await tagRow("v0.3.0").waitFor({ timeout: 10_000 });
      expect(await tagRow("v0.3.0").locator("input").isChecked(), "a tag on a commit origin has isn't ticked");
      expect(await tagRow("v0.1.0").locator("input").isChecked(), "v0.1.0, on a commit origin has, isn't ticked");
      expect(!(await tagRow("try-webdav").locator("input").isChecked()), "a tag on a commit only here is ticked");
      await tagRow("try-webdav").locator(".prune-tag", { hasText: "commit not on origin yet" }).waitFor({ timeout: 2000 });
      await tagRow("v0.3.0").locator(".prune-tag", { hasText: "on origin/main" }).waitFor({ timeout: 2000 });
      await accessible("Push tags");
      await dialog.getByRole("button", { name: "Push 3 tags", exact: true }).click();
      await page.locator(".toast", { hasText: "Pushed 3 tags to origin" }).waitFor({ timeout: 15_000 });
      expect(remoteTags().join(", ") === "v0.1.0, v0.2.0, v0.3.0", `origin has ${remoteTags().join(", ")}`);
      await dismissToast();
      // Only the one left behind is offered now.
      await open();
      await tagRow("try-webdav").waitFor({ timeout: 10_000 });
      expect((await dialog.locator(".prune-row").count()) === 1, "tags origin has are offered again");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await dialog.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      // As it was, for the steps after.
      for (const tag of remoteTags()) git("push", "-q", "origin", `:refs/tags/${tag}`);
      git("tag", "-d", "v0.3.0", "try-webdav");
    }
  });

  await step("pushes the branches chosen from those with commits origin doesn't have", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    // ready: on origin, then a commit ahead of it (made without checking it out); try-sharing:
    // never pushed.
    git("branch", "ready", "origin/main");
    git("push", "-q", "-u", "origin", "ready");
    const lea = { GIT_AUTHOR_NAME: "Lea Fischer", GIT_AUTHOR_EMAIL: "lea@example.com", GIT_COMMITTER_NAME: "Lea Fischer", GIT_COMMITTER_EMAIL: "lea@example.com" };
    const ahead = execFileSync("git", ["-C", demos.notebook, "commit-tree", git("rev-parse", "ready^{tree}"), "-p", "ready", "-m", "Get the export ready"], {
      encoding: "utf8",
      env: { ...process.env, ...lea },
    }).trim();
    git("update-ref", "refs/heads/ready", ahead);
    git("branch", "try-sharing", "main");
    const dialog = page.locator(".dialog", { hasText: "Push branches to origin" });
    const branchRow = (name) => dialog.locator(".prune-row", { has: page.locator(".ref-name", { hasText: new RegExp(`^${name}$`) }) });
    try {
      await page.getByRole("button", { name: "More push options" }).click();
      await page.locator(".menu-item", { hasText: "Push branches…" }).click();
      await branchRow("ready").waitFor({ timeout: 10_000 });
      expect(await branchRow("ready").locator("input").isChecked(), "a branch on origin with a commit to push isn't ticked");
      await branchRow("ready").locator(".prune-tag", { hasText: "↑1 to push" }).waitFor({ timeout: 2000 });
      expect(!(await branchRow("try-sharing").locator("input").isChecked()), "a branch never pushed is ticked");
      await branchRow("try-sharing").locator(".prune-tag", { hasText: "never pushed" }).waitFor({ timeout: 2000 });
      await accessible("Push branches");
      // Only ready, whatever else the demo has to push.
      const none = dialog.getByRole("button", { name: "Select none" });
      if (await none.count()) await none.click();
      else await dialog.getByRole("button", { name: "Select all" }).click().then(() => none.click());
      await branchRow("ready").locator("input").check();
      await dialog.getByRole("button", { name: "Push 1 branch", exact: true }).click();
      await page.locator(".toast", { hasText: "Pushed branch ready to origin" }).waitFor({ timeout: 15_000 });
      const remote = git("remote", "get-url", "origin");
      expect(execFileSync("git", ["-C", remote, "rev-parse", "ready"], { encoding: "utf8" }).trim() === ahead, "origin's ready isn't the commit pushed");
      await dismissToast();
    } finally {
      // As it was, for the steps after.
      git("push", "-q", "origin", ":refs/heads/ready");
      git("branch", "-q", "-D", "ready", "try-sharing");
    }
  });

  await step("pushes a branch to another remote from the Push menu and a branch's menu, and keeps pushing there", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const fork = join(dirname(git("remote", "get-url", "origin")), "notebook-fork.git");
    const at = (ref) => execFileSync("git", ["-C", fork, "rev-parse", ref], { encoding: "utf8" }).trim();
    const head = git("branch", "--show-current");
    const toast = (text) => page.locator(".toast", { hasText: text });
    const push = page.locator(".split-button .tool-button").first();
    execFileSync("git", ["init", "-q", "--bare", fork]);
    git("remote", "add", "fork", fork);
    try {
      await page.evaluate((path) => window.__PREVIEW__.emit("repo-changed", path), demos.notebook);
      // The menu next to Push says where Push goes, and offers the other remote.
      const pushToFork = page.locator(".menu-item", { hasText: "Push to fork" });
      // Once the repository has been read again with the new remote.
      for (let tries = 0; ; tries++) {
        await page.getByRole("button", { name: "More push options" }).click();
        if (await pushToFork.count()) break;
        await page.keyboard.press("Escape");
        expect(tries < 20, "the menu next to Push doesn't offer the fork");
        await page.waitForTimeout(250);
      }
      await page.locator(".menu-item", { hasText: "To origin, where it usually goes" }).waitFor({ timeout: 2000 });
      await pushToFork.locator(".menu-detail", { hasText: "Doesn't have it yet" }).waitFor({ timeout: 2000 });
      await accessible("Push menu with another remote");
      await pushToFork.click();
      await toast(`Pushed ${head} to fork`).waitFor({ timeout: 15_000 });
      expect(at(head) === git("rev-parse", head), `the fork's ${head} isn't the commit pushed`);
      expect(git("rev-parse", "--abbrev-ref", `${head}@{upstream}`) === `origin/${head}`, "pushing to the fork changed where it pulls from");
      // From now on, Push sends it to the fork.
      await toast(`Pushed ${head} to fork`).getByRole("button", { name: "Push there from now on" }).click();
      await toast(`${head} pushes to fork from now on`).waitFor({ timeout: 10_000 });
      expect(git("config", `branch.${head}.pushRemote`) === "fork", "Push there from now on didn't set pushRemote");
      for (let tries = 0; !(await push.getAttribute("title"))?.includes(`fork/${head}`); tries++) {
        expect(tries < 20, "the Push button doesn't say it goes to the fork");
        await page.waitForTimeout(250);
      }
      await dismissToast();
      // A branch that isn't checked out, from its own menu: it never went anywhere, so it
      // starts tracking the fork.
      await page.locator('.sidebar-item[data-drop-branch="fix/search-crash"]').click({ button: "right" });
      await page.locator(".menu-item", { hasText: "Push fix/search-crash to" }).click();
      const choice = page.locator(".menu-item", { hasText: "fork" }).filter({ hasText: "Doesn't have it yet" });
      await choice.waitFor({ timeout: 5000 });
      await page.locator(".menu-item", { hasText: "Where it usually goes" }).waitFor({ timeout: 2000 });
      await choice.click();
      await toast("Pushed fix/search-crash to fork").waitFor({ timeout: 15_000 });
      expect(at("fix/search-crash") === git("rev-parse", "fix/search-crash"), "the fork's fix/search-crash isn't the commit pushed");
      expect(git("rev-parse", "--abbrev-ref", "fix/search-crash@{upstream}") === "fork/fix/search-crash", "fix/search-crash doesn't track the fork");
      expect((await toast("Pushed fix/search-crash to fork").getByRole("button").count()) === 0, "offered to keep pushing where it now goes anyway");
      await dismissToast();
    } finally {
      // As it was, for the steps after.
      for (const args of [["config", "--unset-all", `branch.${head}.pushRemote`], ["branch", "--unset-upstream", "fix/search-crash"]]) {
        try {
          execFileSync("git", ["-C", demos.notebook, ...args], { stdio: "ignore" });
        } catch {
          // It didn't get that far.
        }
      }
      git("remote", "remove", "fork");
      rmSync(fork, { recursive: true, force: true });
      await page.evaluate((path) => window.__PREVIEW__.emit("repo-changed", path), demos.notebook);
    }
  });

  await step("updates a branch you're not on from its menu, undoes it, and updates it after a fetch when that's switched on", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const lea = { GIT_AUTHOR_NAME: "Lea Fischer", GIT_AUTHOR_EMAIL: "lea@example.com", GIT_COMMITTER_NAME: "Lea Fischer", GIT_COMMITTER_EMAIL: "lea@example.com" };
    const commitOn = (parent, message) =>
      execFileSync("git", ["-C", demos.notebook, "commit-tree", git("rev-parse", `${parent}^{tree}`), "-p", parent, "-m", message], {
        encoding: "utf8",
        env: { ...process.env, ...lea },
      }).trim();
    // shared: on origin, which then gets two commits from a teammate; fetched, it's 2 behind
    // origin/shared, with nothing of its own.
    git("branch", "shared", "origin/main");
    git("push", "-q", "-u", "origin", "shared");
    const was = git("rev-parse", "shared");
    const theirs = commitOn(commitOn(was, "Share a notebook with a link"), "Say who a notebook is shared with");
    git("push", "-q", "origin", `${theirs}:refs/heads/shared`);
    git("fetch", "-q", "origin");
    const head = git("rev-parse", "HEAD");
    const headBranch = git("branch", "--show-current");
    // The demo's feature/export lags behind origin's too, once fetched: it's updated with shared.
    const exportWas = git("rev-parse", "feature/export");
    const stayed = () => git("rev-parse", "HEAD") === head && git("branch", "--show-current") === headBranch;
    try {
      await page.keyboard.press("F5");
      const entry = page.locator(".sidebar-item", { has: page.locator(".sidebar-name", { hasText: /^shared$/ }) }).first();
      await entry.waitFor({ timeout: 10_000 });
      await entry.click({ button: "right" });
      const update = page.getByRole("menuitem", { name: /^Update shared from origin\/shared/ });
      await update.waitFor({ timeout: 5000 });
      const words = await update.textContent();
      expect(words.includes(`Adds its 2 new commits. You stay on ${headBranch}.`), `the item says "${words}"`);
      await accessible("a branch's menu with Update");
      await update.click();
      await page.locator(".toast", { hasText: "Updated shared with 2 new commits from origin/shared" }).waitFor({ timeout: 10_000 });
      expect(git("rev-parse", "shared") === theirs, "shared isn't at origin/shared");
      expect(stayed(), "updating checked something out");
      // Undo puts it back where it was.
      await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
      await page.locator(".toast", { hasText: "Moved shared back to" }).waitFor({ timeout: 10_000 });
      expect(git("rev-parse", "shared") === was, "undo didn't move shared back");
      await dismissToast();

      // Settings → Fetching: off until it's switched on; on, a fetch updates shared.
      await page.keyboard.press("Control+,");
      await page.getByRole("tab", { name: "Fetching", exact: true }).click();
      const automatic = page.getByRole("switch", { name: "Update other branches automatically" });
      expect((await automatic.getAttribute("aria-checked")) === "false", "updating other branches is on before it's switched on");
      await automatic.click();
      await page.getByRole("button", { name: "Done" }).click();
      await page.getByRole("button", { name: "Fetch", exact: true }).click();
      await page.locator(".toast", { hasText: /^Fetched from origin\. Updated .*shared \(2 new commits\)/ }).waitFor({ timeout: 15_000 });
      expect(git("rev-parse", "shared") === theirs, "the fetch didn't update shared");
      expect(git("rev-parse", "feature/export") === git("rev-parse", "origin/feature/export"), "the fetch didn't update feature/export");
      expect(stayed(), "the fetch checked something out");
      await dismissToast();
    } finally {
      // As it was, for the steps after.
      for (let tries = 0; tries < 3 && (await page.locator(".settings-window, .context-menu").count()) > 0; tries++) await page.keyboard.press("Escape");
      await page.evaluate(() => localStorage.removeItem("tributary.fetch.updateOthers"));
      git("push", "-q", "origin", ":refs/heads/shared");
      git("branch", "-q", "-D", "shared");
      git("update-ref", "refs/heads/feature/export", exportWas);
      await page.keyboard.press("F5");
    }
  });

  await step("moves origin to an empty repository, copying the branches it only remembers, and keeps work a fetch would lose", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const at = (repo, ...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
    const was = git("remote", "get-url", "origin");
    // origin's branches as remembered here, put back afterwards for the steps after (a fetch
    // would bring in the teammate's commits they expect not to have yet).
    const remembered = git("for-each-ref", "--format=%(refname) %(objectname) %(symref)", "refs/remotes/origin/")
      .split("\n")
      .filter((line) => line && !line.split(" ")[2]);
    // share/ideas: pushed to origin and deleted here, so it's only remembered, with work
    // found nowhere else.
    const idea = git("commit-tree", git("rev-parse", "main^{tree}"), "-p", "main", "-m", "Sketch the sharing screen");
    git("push", "-q", "origin", `${idea}:refs/heads/share/ideas`);
    git("update-ref", "refs/remotes/origin/share/ideas", idea);
    // The new, empty repository the notebook moves to.
    const moved = join(folder, "notebook-moved.git");
    execFileSync("git", ["init", "-q", "--bare", "--initial-branch=main", moved]);
    const settings = page.locator(".dialog", { hasText: "Settings for notebook" });
    const move = page.locator(".dialog", { hasText: "Move origin to a new address?" });
    try {
      await page.getByRole("button", { name: "Manage remotes" }).click();
      await settings.getByRole("tab", { name: "Remotes", selected: true }).waitFor({ timeout: 10_000 });
      await settings.getByRole("button", { name: "Edit origin" }).click();
      await settings.getByLabel("Address", { exact: true }).fill(moved);
      await settings.getByRole("button", { name: "Save" }).click();
      // The new address hasn't got share/ideas: asked about before anything changes.
      await move.waitFor({ timeout: 15_000 });
      expect((await move.innerText()).includes("share/ideas"), `the move doesn't name share/ideas: ${(await move.innerText()).replace(/\s+/g, " ")}`);
      expect(git("remote", "get-url", "origin") === was, "origin moved before the question was answered");
      await accessible("Move a remote");
      expect(await move.getByRole("radio", { name: /Copy (it|them) to the new address/ }).isChecked(), "copying isn't what's offered first");
      await move.getByRole("button", { name: /^Move and copy/ }).click();
      await page.locator(".toast", { hasText: /Moved origin to .*, and copied \d+ branches there/ }).waitFor({ timeout: 20_000 });
      await move.waitFor({ state: "detached", timeout: 5000 });
      expect(git("remote", "get-url", "origin") === moved, `origin is at ${git("remote", "get-url", "origin")}`);
      const copied = at(moved, "for-each-ref", "--format=%(refname:strip=2)", "refs/heads").split("\n");
      expect(copied.includes("share/ideas") && copied.includes("main"), `the new repository has ${copied.join(", ")}`);
      await dismissToast();
      await page.keyboard.press("Escape");
      await settings.waitFor({ state: "detached", timeout: 5000 });

      // share/ideas goes from the new repository: a fetch keeps its work aside and asks.
      at(moved, "update-ref", "-d", "refs/heads/share/ideas");
      const keep = page.locator(".dialog", { hasText: "Keep 1 branch origin no longer has?" });
      await page.getByRole("button", { name: "Fetch", exact: true }).click();
      await keep.waitFor({ timeout: 20_000 });
      await keep.locator(".prune-row", { hasText: "origin/share/ideas" }).locator(".prune-tag", { hasText: "1 commit only there" }).waitFor({ timeout: 5000 });
      await accessible("Keep branches");
      await keep.getByRole("button", { name: "Keep it as a branch" }).click();
      await page.locator(".toast", { hasText: "Kept a branch here, as share/ideas" }).waitFor({ timeout: 15_000 });
      expect(git("rev-parse", "share/ideas") === idea, "share/ideas isn't kept at its commit");
      await dismissToast();
    } finally {
      // As it was, for the steps after.
      for (let tries = 0; tries < 3 && (await page.locator(".dialog").count()) > 0; tries++) await page.keyboard.press("Escape");
      git("remote", "set-url", "origin", was);
      // Where origin's branches come from, as remembered: back at its own address, so the next
      // fetch doesn't take it for a move.
      git("config", "tributary.origin.fetchedfrom", was);
      for (const line of git("for-each-ref", "--format=%(refname)", "refs/remotes/origin/", "refs/tributary/gone/", "refs/tributary/moved/").split("\n").filter(Boolean)) {
        if (line !== "refs/remotes/origin/HEAD") git("update-ref", "-d", line);
      }
      for (const line of remembered) {
        const [reference, id] = line.split(" ");
        git("update-ref", reference, id);
      }
      execFileSync("git", ["-C", was, "update-ref", "-d", "refs/heads/share/ideas"]);
      try {
        git("branch", "-q", "-D", "share/ideas");
      } catch {
        // Not kept, if the step stopped before.
      }
      rmSync(moved, { recursive: true, force: true });
      await page.keyboard.press("F5");
    }
  });

  await turns(context);
  await sync(context);
}
