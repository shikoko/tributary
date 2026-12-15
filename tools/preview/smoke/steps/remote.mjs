// The smoke test: Pushing tags and branches, updating a branch you're not on, syncing and force pushing, a remote branch renamed, asking for an SSH key's passphrase, and settings in a repository.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export default async function ({ page, demos, folder, step, expect, accessible, dismissToast, row, openNotebook }) {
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

  await step("syncs a branch with commits on both sides, force pushes it when it was rewritten, and pushes past a hook that fails", async () => {
    const was = (await page.locator('.tabs > .tab[aria-selected="true"]').textContent()).trim();
    await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
    await row("Export notes as Markdown").waitFor({ timeout: 10_000 });
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    // A teammate pushes a commit of their own to main.
    const teammate = join(folder, "sync-teammate");
    execFileSync("git", ["clone", "-q", git("remote", "get-url", "origin"), teammate]);
    // Lea's commits are hers, whatever identity git has in the environment here.
    const lea = { GIT_AUTHOR_NAME: "Lea Fischer", GIT_AUTHOR_EMAIL: "lea@example.com", GIT_COMMITTER_NAME: "Lea Fischer", GIT_COMMITTER_EMAIL: "lea@example.com" };
    const theirs = (...args) => execFileSync("git", ["-C", teammate, ...args], { encoding: "utf8", env: { ...process.env, ...lea } }).trim();
    writeFileSync(join(teammate, "TEAM.md"), "Who looks after what.\n");
    theirs("add", "TEAM.md");
    theirs("commit", "-qm", "Say who looks after what");
    theirs("push", "-q", "origin", "HEAD:main");
    // Fetched, main has commits on both sides: Push becomes Sync.
    await page.getByRole("button", { name: "Fetch", exact: true }).click();
    const sync = page.locator(".split-button .tool-button").first();
    await sync.filter({ hasText: "Sync" }).waitFor({ timeout: 15_000 });
    await sync.click();
    // git won't merge while changes are staged (the notebook has some): Sync offers to put
    // them aside, sync, and bring them back, as a pull does.
    const synced = page.locator(".toast", { hasText: /Synced main: pulled \d+ commits?, then pushed \d+ commits?/ });
    const aside = page.getByRole("button", { name: "Stash changes and retry" });
    await synced.or(aside).first().waitFor({ timeout: 20_000 });
    if (await aside.isVisible()) await aside.click();
    await synced.waitFor({ timeout: 20_000 });
    expect(git("rev-parse", "main") === git("rev-parse", "origin/main"), "main and origin/main differ after syncing");
    expect(git("ls-tree", "--name-only", "main").split("\n").includes("TEAM.md"), "the teammate's commit wasn't pulled");
    await dismissToast();
    // Amended after it was pushed: Sync stops before pulling the old version back, and asks
    // for a force push instead. Nothing is pushed.
    const pushed = git("rev-parse", "main");
    // --only: just the message, not what's staged.
    git("-c", "user.name=Sam Okafor", "-c", "user.email=sam@example.com", "commit", "-q", "--amend", "--only", "--allow-empty", "-m", "Sync with the team, amended");
    // The remote moves on too, so main has commits on both sides again.
    theirs("pull", "-q", "--no-rebase", "origin", "main");
    writeFileSync(join(teammate, "TEAM.md"), "Who looks after what, and when.\n");
    theirs("commit", "-qam", "Say when, too");
    theirs("push", "-q", "origin", "HEAD:main");
    await page.getByRole("button", { name: "Fetch", exact: true }).click();
    await sync.filter({ hasText: "Sync" }).waitFor({ timeout: 15_000 });
    await sync.click();
    const dialog = page.locator(".dialog", { hasText: "Force push main?" });
    await dialog.getByText("Sync stopped.", { exact: false }).waitFor({ timeout: 20_000 });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(git("rev-parse", "origin/main") !== git("rev-parse", "main"), "something was pushed");
    // Force pushed, the dialog goes and the push shows its progress, like any push. A slow
    // pre-push hook gives it time to show, and to be checked.
    const theirTip = git("rev-parse", "origin/main");
    const hook = join(demos.notebook, git("rev-parse", "--git-path", "hooks/pre-push"));
    mkdirSync(dirname(hook), { recursive: true });
    writeFileSync(hook, "#!/bin/sh\nsleep 4\n");
    chmodSync(hook, 0o755);
    await sync.click();
    await dialog.getByText("Sync stopped.", { exact: false }).waitFor({ timeout: 20_000 });
    // main is protected here: its name is typed first.
    await dialog.getByLabel("Type main to confirm").fill("main");
    await dialog.getByRole("button", { name: "Force push", exact: true }).click();
    await dialog.waitFor({ state: "detached", timeout: 5000 });
    const strip = page.locator(".progress-strip", { hasText: "Force pushing" });
    await strip.waitFor({ timeout: 5000 });
    // Its bar is a progress bar named for what's running, and its Cancel button is beside it,
    // not inside it.
    await strip.getByRole("progressbar", { name: "Force pushing" }).waitFor({ timeout: 2000 });
    await strip.getByRole("button", { name: "Cancel" }).waitFor({ timeout: 2000 });
    await accessible("a push's progress, with its Cancel button", page, { within: ".progress-strip" });
    await page.locator(".toast", { hasText: "Force pushed main to origin" }).waitFor({ timeout: 20_000 });
    expect(git("rev-parse", "origin/main") === git("rev-parse", "main"), "main wasn't force pushed");
    await dismissToast();
    rmSync(hook);
    // The teammate pushes again before main is fetched, and main is amended again: a force
    // push stops for the teammate's commit, says whose it is, and lists it.
    theirs("fetch", "-q");
    theirs("reset", "-q", "--hard", "origin/main");
    writeFileSync(join(teammate, "TEAM.md"), "Who looks after what, when, and why.\n");
    theirs("commit", "-qam", "Say why, too");
    theirs("push", "-q", "origin", "HEAD:main");
    const theirNew = theirs("rev-parse", "HEAD");
    git("-c", "user.name=Sam Okafor", "-c", "user.email=sam@example.com", "commit", "-q", "--amend", "--only", "--allow-empty", "-m", "Sync with the team, amended again");
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Commands" }).locator("input").fill("force push");
    await page.keyboard.press("Enter");
    await dialog.getByLabel("Type main to confirm").fill("main");
    expect(!(await dialog.getByRole("checkbox").isChecked()), "the box to replace someone else's commits starts ticked");
    await dialog.getByRole("button", { name: "Force push", exact: true }).click();
    const stopped = page.locator(".error-explained", { hasText: "Force push stopped: origin/main has a commit you haven't fetched, by Lea Fischer" });
    await stopped.locator(".error-commits li", { hasText: "Say why, too" }).waitFor({ timeout: 20_000 });
    expect(git("rev-parse", "origin/main") === theirNew, "the teammate's commit wasn't fetched to be seen");
    expect(git("ls-remote", "origin", "refs/heads/main").startsWith(theirNew), "the safe force push replaced the teammate's commit");
    // git's own message is there too, behind a toggle.
    await stopped.getByRole("button", { name: "Show git's message" }).click();
    await stopped.locator(".error-git", { hasText: "stale info" }).waitFor({ timeout: 5000 });
    // Force push anyway…: the dialog again, with the box ticked; it replaces the commit too.
    await stopped.getByRole("button", { name: "Force push anyway…" }).click();
    await dialog.getByLabel("Type main to confirm").fill("main");
    expect(await dialog.getByRole("checkbox").isChecked(), "the box to replace someone else's commits wasn't ticked");
    await dialog.getByRole("button", { name: "Force push anyway" }).click();
    await page.locator(".toast", { hasText: "Force pushed main to origin" }).waitFor({ timeout: 20_000 });
    expect(git("ls-remote", "origin", "refs/heads/main").startsWith(git("rev-parse", "main")), "main wasn't force pushed over the teammate's commit");
    expect(!(await stopped.isVisible()), "the error stayed after the force push");
    await dismissToast();
    // A pre-push hook that fails stops a push: the banner says which hook, shows what it
    // printed, and pushes without it when asked.
    writeFileSync(hook, "#!/bin/sh\necho 'Found 2 problems in TEAM.md' >&2\nexit 1\n");
    chmodSync(hook, 0o755);
    const sam = { ...process.env, GIT_AUTHOR_NAME: "Sam Okafor", GIT_AUTHOR_EMAIL: "sam@example.com", GIT_COMMITTER_NAME: "Sam Okafor", GIT_COMMITTER_EMAIL: "sam@example.com" };
    execFileSync("git", ["-C", demos.notebook, "commit", "-q", "--allow-empty", "-m", "Tidy the team notes"], { env: sam });
    await page.keyboard.press("F5");
    await sync.filter({ hasText: "Push" }).click({ timeout: 15_000 });
    const hooked = page.locator(".hook-failure", { hasText: "The pre-push hook stopped the push" });
    await hooked.locator(".hook-output", { hasText: "Found 2 problems in TEAM.md" }).waitFor({ timeout: 20_000 });
    expect(!git("ls-remote", "origin", "refs/heads/main").startsWith(git("rev-parse", "main")), "the hook didn't stop the push");
    await hooked.getByRole("button", { name: "Push anyway (skip hooks)" }).click();
    await page.locator(".toast", { hasText: "Pushed main to origin" }).waitFor({ timeout: 20_000 });
    expect(git("ls-remote", "origin", "refs/heads/main").startsWith(git("rev-parse", "main")), "main wasn't pushed without the hook");
    await dismissToast();
    rmSync(hook);
    // Back as it was before the amend, for the steps after this one (the working files as they are).
    git("push", "-q", "--force", "origin", `${theirTip}:main`);
    git("reset", "-q", "--soft", pushed);
    await page.keyboard.press("F5");
    await page.locator(".tabs > .tab[data-path]").filter({ hasText: new RegExp(`^${was}$`) }).dispatchEvent("mousedown", { button: 0 });
    await page.locator('.tabs > .tab[aria-selected="true"]', { hasText: was }).waitFor({ timeout: 10_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
  });

  await step("offers to go with another remote branch when a branch's own was renamed on the remote", async () => {
    const was = (await page.locator('.tabs > .tab[aria-selected="true"]').textContent()).trim();
    await page.locator(".tab", { hasText: /^notebook$/ }).dispatchEvent("mousedown", { button: 0 });
    await row("Export notes as Markdown").waitFor({ timeout: 10_000 });
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const remote = git("remote", "get-url", "origin");
    const bare = (...args) => execFileSync("git", ["--git-dir", remote, ...args], { encoding: "utf8" }).trim();
    // main is renamed to trunk on the remote, which makes it its main branch: pulling fails.
    bare("branch", "-m", "main", "trunk");
    bare("symbolic-ref", "HEAD", "refs/heads/trunk");
    await page.locator(".toolbar .tool-button", { hasText: "Pull" }).first().click();
    const banner = page.locator(".error-explained", { hasText: "origin has no branch called main any more" });
    const use = banner.getByRole("button", { name: "Use origin/trunk" });
    await use.waitFor({ timeout: 20_000 });
    await banner.getByText("It's origin's main branch, and has everything origin/main had.").waitFor({ timeout: 5000 });
    // Choose another…: origin's branches, the likely one first, with a box to rename main to match.
    await banner.getByRole("button", { name: "Choose another…" }).click();
    const dialog = page.locator(".dialog", { hasText: "Which branch on origin does main go with?" });
    const first = dialog.locator(".merge-method").first();
    await first.waitFor({ timeout: 10_000 });
    expect((await first.textContent()).includes("origin/trunk") && (await first.textContent()).includes("origin's main branch"), "origin/trunk isn't first, as origin's main branch");
    expect(await dialog.getByRole("checkbox", { name: /Also rename main to trunk/ }).isChecked(), "the box to rename main to match isn't ticked");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    // The likely one, in one click: main goes with origin/trunk.
    await use.click();
    await page.locator(".toast", { hasText: "main now goes with origin/trunk" }).waitFor({ timeout: 20_000 });
    expect(git("config", "branch.main.merge") === "refs/heads/trunk", "main doesn't go with origin/trunk");
    expect(!(await banner.isVisible()), "the error stayed after it was fixed");
    await dismissToast();
    // Back as it was, for the steps after this one.
    bare("branch", "-m", "trunk", "main");
    bare("symbolic-ref", "HEAD", "refs/heads/main");
    git("fetch", "-q", "--prune", "origin");
    git("branch", "-q", "--set-upstream-to=origin/main", "main");
    await page.keyboard.press("F5");
    await page.locator(".tabs > .tab[data-path]").filter({ hasText: new RegExp(`^${was}$`) }).dispatchEvent("mousedown", { button: 0 });
    await page.locator('.tabs > .tab[aria-selected="true"]', { hasText: was }).waitFor({ timeout: 10_000 });
    await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
  });

  await step("asks for an SSH key's passphrase when a fetch needs it, again when it's wrong, stops when cancelled, and offers the SSH keys when the key is refused", async () => {
    const git = (...args) => execFileSync("git", ["-C", demos.notebook, ...args], { encoding: "utf8" }).trim();
    const was = git("remote", "get-url", "origin");
    // origin's branches as remembered here, put back afterwards for the steps after.
    const remembered = git("for-each-ref", "--format=%(refname) %(objectname) %(symref)", "refs/remotes/origin/")
      .split("\n")
      .filter((line) => line && !line.split(" ")[2]);
    // Like ssh with a key that has a passphrase ("rosa"): it asks through SSH_ASKPASS, as ssh
    // does, three times before it gives up.
    const ssh = join(folder, "ssh-with-a-passphrase.sh");
    writeFileSync(
      ssh,
      `#!/bin/sh
for arg; do last=$arg; done
tries=0
while [ $tries -lt 3 ]; do
  answer=$("$SSH_ASKPASS" "Enter passphrase for key '$HOME/.ssh/id_ed25519': ") || exit 255
  [ "$answer" = "rosa" ] && exec sh -c "$last"
  tries=$((tries + 1))
done
echo "git@gitlab.com: Permission denied (publickey)." >&2
exit 255
`,
    );
    chmodSync(ssh, 0o755);
    git("config", "core.sshCommand", ssh);
    git("config", "ssh.variant", "simple");
    git("remote", "set-url", "origin", `ssh://git@gitlab.com${was}`);
    const dialog = page.getByRole("alertdialog", { name: "Unlock your SSH key" });
    const field = dialog.getByLabel("Passphrase", { exact: true });
    const wrong = dialog.getByText("That passphrase didn't work. Try again.");
    const fetch = () => page.getByRole("button", { name: "Fetch", exact: true }).click();
    const banner = page.locator(".error-explained", { hasText: "gitlab.com didn't accept your SSH key" });
    try {
      await fetch();
      await dialog.waitFor({ timeout: 20_000 });
      await dialog.getByText("Git needs the passphrase for your SSH key id_ed25519.").waitFor({ timeout: 2000 });
      expect(await field.evaluate((element) => element === document.activeElement), "the passphrase field doesn't have the focus");
      expect((await field.getAttribute("type")) === "password", "the passphrase shows as it's typed");
      await accessible("Unlock an SSH key");
      await page.keyboard.type("tulip");
      await page.keyboard.press("Enter");
      // Wrong: asked again, with the field emptied.
      await wrong.waitFor({ timeout: 20_000 });
      expect((await field.inputValue()) === "", "the wrong passphrase is still in the field");
      await page.keyboard.type("rosa");
      await dialog.getByRole("button", { name: "Show what's typed" }).click();
      expect((await field.getAttribute("type")) === "text", "Show what's typed doesn't show it");
      await dialog.getByRole("button", { name: "Unlock" }).click();
      // The fetch, and what it runs after (ls-remote), use it without asking again.
      await page.locator(".toast", { hasText: "Fetched from origin" }).waitFor({ timeout: 20_000 });
      expect((await page.getByRole("alertdialog").count()) === 0, "the window stayed, or asked again, once the passphrase was right");
      await dismissToast();

      // Asked again for the next fetch, since it isn't kept. Cancelled: stopped, with no error.
      await fetch();
      await dialog.waitFor({ timeout: 20_000 });
      expect((await field.inputValue()) === "" && !(await wrong.isVisible()), "the window remembers the last fetch's passphrase");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await page.locator(".toast", { hasText: "Cancelled" }).waitFor({ timeout: 20_000 });
      await dialog.waitFor({ state: "detached", timeout: 5000 });
      expect(!(await page.locator(".error-explained").isVisible()), "cancelling showed an error");
      await dismissToast();

      // Wrong three times: ssh gives up, and the error says what to check, with the keys a click away.
      await fetch();
      for (let tries = 0; tries < 3; tries++) {
        await dialog.waitFor({ timeout: 20_000 });
        if (tries > 0) await wrong.waitFor({ timeout: 20_000 });
        await field.fill("tulip");
        await page.keyboard.press("Enter");
        if (tries < 2) await wrong.waitFor({ timeout: 20_000 });
      }
      await banner.waitFor({ timeout: 20_000 });
      await banner.getByText("Check that the key is added to your account on gitlab.com.", { exact: false }).waitFor({ timeout: 2000 });
      await dismissToast();
      await banner.getByRole("button", { name: "SSH keys" }).click();
      const settings = page.locator(".settings-window");
      await settings.getByRole("tab", { name: "SSH keys", selected: true }).waitFor({ timeout: 10_000 });
      await page.keyboard.press("Escape");
      await settings.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      // As it was, for the steps after.
      for (let tries = 0; tries < 3 && (await page.locator(".dialog").count()) > 0; tries++) await page.keyboard.press("Escape");
      git("remote", "set-url", "origin", was);
      git("config", "--unset", "core.sshCommand");
      git("config", "--unset", "ssh.variant");
      git("config", "tributary.origin.fetchedfrom", was);
      for (const line of remembered) {
        const [reference, id] = line.split(" ");
        git("update-ref", reference, id);
      }
      rmSync(ssh, { force: true });
      await page.keyboard.press("F5");
      await page.locator(".commit-row").first().waitFor({ timeout: 10_000 });
    }
  });

  await step("exports the settings to a git repository, and imports them back", async () => {
    const remote = join(folder, "settings.git");
    execFileSync("git", ["init", "--quiet", "--bare", remote]);
    await page.keyboard.press("Control+,");
    const settings = page.locator(".settings-window");
    await settings.locator(".settings-nav").getByText("Export and import").click();
    await settings.getByRole("button", { name: "Export to a repository…" }).click();
    const dialog = page.locator(".settings-repository-window");
    await dialog.getByLabel("Repository").fill(remote);
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    await page.locator(".toast", { hasText: "Exported your settings to the repository" }).waitFor({ timeout: 20_000 });
    const exported = JSON.parse(execFileSync("git", ["--git-dir", remote, "show", "HEAD:tributary-settings.json"], { encoding: "utf8" }));
    expect(exported.app === "Tributary" && Object.keys(exported.settings).length > 3, "the settings weren't committed");
    await settings.getByRole("button", { name: "Import from a repository…" }).click();
    expect((await dialog.getByLabel("Repository").inputValue()) === remote, "the link wasn't remembered");
    const reloaded = page.waitForEvent("load", { timeout: 15_000 });
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await page.locator(".toast", { hasText: "Imported" }).waitFor({ timeout: 20_000 });
    // Tributary starts again with them.
    await reloaded;
  });
}
