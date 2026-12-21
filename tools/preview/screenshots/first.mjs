// The README's first screenshots (see screenshots.mjs): the overview, staging lines, conflicts, blame, comparing, pull requests and checks, reviews, textures, actors and issues.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STUDIO_PULL_REQUEST_CONVERSATIONS, STUDIO_PULL_REQUEST_DETAILS, STUDIO_PULL_REQUESTS } from "../demo.mjs";
import { demos, fresh, git, open, people, row, settle } from "./session.mjs";

export default {
  /** The commit graph with each commit's CI, and a merge commit's details with its checks. */
  async overview() {
    const folder = demos.notebook;
    // On GitHub, so its commits show their checks.
    git(folder, ["remote", "add", "github", "https://github.com/example/notebook.git"]);
    const ids = (...args) => git(folder, ["log", "--all", "--format=%H %s", ...args]).split("\n").filter(Boolean);
    const ciStates = {};
    for (const line of ids()) {
      const [id, ...words] = line.split(" ");
      const subject = words.join(" ");
      // As the branches' pull requests below say: running on export, failing on themes.
      const pending = ["Prepare the 0.3 release notes", "Export a whole notebook as a zip"];
      const failed = ["Add a theme picker", "High-contrast theme"];
      ciStates[id.slice(0, 12)] = pending.includes(subject) ? "pending" : failed.includes(subject) ? "failure" : "success";
    }
    const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
    const ran = (from, to) => ({ startedAt: ago(from), finishedAt: ago(to), workflow: "Checks", trigger: "on push to main" });
    const commitChecks = {
      site: "GitHub",
      forge: "github",
      canRerun: false,
      checks: [
        { name: "Build (macOS)", state: "success", url: "https://github.com/example/notebook/actions/runs/1", detail: null, ...ran(3 * 86_400 + 600, 3 * 86_400 + 408) },
        { name: "Build (Windows)", state: "success", url: "https://github.com/example/notebook/actions/runs/2", detail: null, ...ran(3 * 86_400 + 600, 3 * 86_400 + 361) },
        { name: "Tests", state: "success", url: "https://github.com/example/notebook/actions/runs/3", detail: null, ...ran(3 * 86_400 + 600, 3 * 86_400 + 492) },
        { name: "Lint", state: "success", url: "https://github.com/example/notebook/actions/runs/4", detail: null, ...ran(3 * 86_400 + 600, 3 * 86_400 + 578) },
      ],
    };
    // Open pull requests on three branches, each with its checks on its badge: passing,
    // failing and still running.
    git(folder, ["push", "-q", "origin", "feature/themes", "feature/export-pdf"]);
    const request = (number, branch, title, author, checks) => ({ number, title, url: `https://github.com/example/notebook/pull/${number}`, remote: "origin", branch, draft: false, author, checks, forge: "github" });
    const pullRequests = [
      request(19, "feature/export", "Export a whole notebook as a zip", "sam-okafor", "pending"),
      request(20, "feature/themes", "A theme picker, with a high-contrast theme", "lena-fischer", "failure"),
      request(21, "feature/export-pdf", "Export a notebook as a PDF", "sam-okafor", "success"),
    ];
    // The branch column wide enough for the names beside their pull requests.
    const page = await open(folder, { preview: { ciStates, commitChecks, pullRequests }, storage: { "tributary.columns": { refs: 236, graph: null } } });
    await row(page, "Merge pull request #18 from feature/sync").click();
    await page.locator(".details", { hasText: "Merge pull request #18" }).waitFor();
    await page.locator(".graph-ci").first().waitFor({ timeout: 10_000 });
    await settle(page, 800);
    return page;
  },

  /** Your changes side by side, coloured by syntax. */
  async "side-by-side"() {
    const store = join(fresh().notebook, "src", "store.ts");
    let text = readFileSync(store, "utf8").replace("const VERSION = 2;", "const VERSION = 3;").replace("const PAGE_SIZE = 200;", "const PAGE_SIZE = 500;");
    writeFileSync(store, `${text}\n// Old notes are compacted once a week.\nexport const COMPACT_DAYS = 7;\n`);
    const page = await open(demos.notebook, { storage: { "tributary.diff.sideBySide": true } });
    await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
    await page.locator(".details .file", { hasText: "store.ts" }).first().click();
    await page.locator(".diff-split-row").first().waitFor();
    await settle(page);
    return page;
  },

  /** Lines chosen to stage, in one column. */
  async "stage-lines"() {
    const store = join(fresh().notebook, "src", "store.ts");
    const text = readFileSync(store, "utf8").replace("const VERSION = 2;", "const VERSION = 3;").replace("const PAGE_SIZE = 200;", "const PAGE_SIZE = 500;");
    writeFileSync(store, `${text}\n// Old notes are compacted once a week.\nexport const COMPACT_DAYS = 7;\n`);
    const page = await open(demos.notebook);
    await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
    await page.locator(".details .file", { hasText: "store.ts" }).first().click();
    const view = page.locator(".diff-view");
    await view.locator(".diff-row.removed", { hasText: "VERSION = 2" }).locator(".diff-number").first().click();
    await view.locator(".diff-row.added", { hasText: "VERSION = 3" }).locator(".diff-number").nth(1).click({ modifiers: ["Shift"] });
    await page.locator(".line-bar").waitFor();
    await settle(page);
    return page;
  },

  /** A merge conflict, resolved here. */
  async conflicts() {
    const folder = fresh().notebook;
    const store = join(folder, "src", "store.ts");
    const before = readFileSync(store, "utf8");
    git(folder, ["stash", "push", "-q", "--include-untracked"]);
    git(folder, ["switch", "-q", "-c", "feature/storage-v4"], people.priya);
    writeFileSync(store, before.replace("const VERSION = 2;", "const VERSION = 4;").replace("const PAGE_SIZE = 200;", "const PAGE_SIZE = 250;"));
    git(folder, ["commit", "-q", "-am", "Move notes to storage version 4"], people.priya);
    git(folder, ["switch", "-q", "main"]);
    writeFileSync(store, before.replace("const VERSION = 2;", "const VERSION = 3;").replace("const PAGE_SIZE = 200;", "const PAGE_SIZE = 500;"));
    git(folder, ["commit", "-q", "-am", "Load more notes at once"]);
    try {
      git(folder, ["merge", "feature/storage-v4"]);
    } catch {
      // It stops with the conflict, as it should.
    }
    const page = await open(folder);
    await page.locator(".commit-row", { has: page.locator(".summary.wip") }).click();
    await page.locator(".details .conflicts .file", { hasText: "store.ts" }).click();
    const card = page.locator(".conflict-card").first();
    await card.waitFor();
    await card.getByRole("button", { name: "Mine, then theirs" }).click();
    await settle(page);
    return page;
  },

  /** Who changed each line, with the step back to before a change. */
  async blame() {
    const page = await open(fresh().notebook);
    await row(page, "Speed up opening large notebooks").click();
    await page.locator(".details .file", { hasText: "store.ts" }).first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Who changed each line" }).click();
    const priya = page.locator(".blame-gutter-cell", { has: page.locator(".blame-gutter", { hasText: "Priya Nair" }) }).first();
    await priya.waitFor();
    await priya.hover();
    await settle(page);
    return page;
  },

  /** A branch compared with the checked-out one. */
  async compare() {
    const page = await open(demos.notebook);
    await page.locator(".commit-list .ref-pill:is([title^='Branch feature/export (local'], [data-hint^='Branch feature/export (local'])").first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Compare with main" }).click();
    await page.locator(".compare-panel .file", { hasText: "zip.ts" }).waitFor();
    // Off the commit list, so no commit's preview pops up.
    await page.locator(".compare-panel").hover({ position: { x: 200, y: 600 } });
    await settle(page, 800);
    return page;
  },

  /** A branch's menu saying whether merging it would conflict, worked out without merging. */
  async "merge-check"() {
    const page = await open(fresh().studio);
    await page.locator(".commit-list .ref-pill:is([title*='art/barber-v2'], [data-hint*='art/barber-v2'])").first().click({ button: "right" });
    await page.locator(".menu-detail", { hasText: "Conflicts in" }).first().waitFor({ timeout: 20_000 });
    await settle(page);
    return page;
  },

  /** What changed when a teammate force-pushed a branch, commit by commit. */
  async rewrite() {
    const page = await open(fresh().studio);
    await page.locator(".commit-list .ref-pill:is([title*='fix/stool'], [data-hint*='fix/stool'])").first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: /^Show and hide/ }).click();
    await page.locator(".menu-item", { hasText: "force-pushed" }).click();
    await page.locator(".rewrite-pair").first().waitFor();
    await settle(page);
    return page;
  },

  /** A pull request's reviews and checks. */
  async "pull-request"() {
    const page = await open(fresh().studio, {
      preview: { pullRequests: STUDIO_PULL_REQUESTS, pullRequestDetails: STUDIO_PULL_REQUEST_DETAILS, conversations: STUDIO_PULL_REQUEST_CONVERSATIONS },
    });
    await page.locator(".pr-badge", { hasText: "#14" }).first().click();
    await page.locator(".request-view .request-check").first().waitFor();
    await settle(page);
    return page;
  },

  /** A pull request's checks: the tributaries flowing into the verdict, and the timeline in workflow runs. */
  async checks() {
    const page = await open(fresh().studio, {
      preview: { pullRequests: STUDIO_PULL_REQUESTS, pullRequestDetails: STUDIO_PULL_REQUEST_DETAILS, conversations: STUDIO_PULL_REQUEST_CONVERSATIONS },
    });
    await page.getByRole("button", { name: "Close details" }).click().catch(() => {});
    await page.locator(".pr-badge", { hasText: "#14" }).first().click();
    const card = page.locator(".request-status");
    await card.locator(".tributaries").waitFor();
    await card.evaluate((status) => status.scrollIntoView({ block: "start" }));
    // The waves draw in.
    await settle(page, 2500);
    return page;
  },

  /** What makes a repository big: its biggest files in all of the history, by kind and folder. */
  async "what-makes-it-big"() {
    const page = await open(fresh().studio);
    await page.locator(".menu-bar-item", { hasText: "Repository" }).dispatchEvent("mousedown", { button: 0 });
    await page.locator(".menu-item", { hasText: "Tools" }).hover();
    await page.locator(".menu-item", { hasText: "What Makes It Big" }).click();
    await page.locator(".big-window .big").waitFor({ timeout: 30_000 });
    await settle(page, 900);
    return page;
  },

  /** A pull request's conversation, with a reply being written. */
  async review() {
    const page = await open(fresh().studio, {
      preview: { pullRequests: STUDIO_PULL_REQUESTS, pullRequestDetails: STUDIO_PULL_REQUEST_DETAILS, conversations: STUDIO_PULL_REQUEST_CONVERSATIONS },
    });
    await page.locator(".pr-badge", { hasText: "#12" }).first().click();
    const view = page.locator(".request-view");
    await view.locator(".request-conversation").waitFor();
    await view.locator(".request-reply").first().click();
    await view.locator(".comment-box textarea").first().fill("Makes sense. Approving once the scissors are in.");
    await view.locator(".request-section", { hasText: "Conversation" }).evaluate((section) => section.scrollIntoView({ block: "start" }));
    await settle(page);
    return page;
  },

  /** A Photoshop texture's changed pixels. */
  async textures() {
    const page = await open(fresh().studio);
    await row(page, "Sign: paint a mug of ale next to the mark").click();
    await page.locator(".details .file", { hasText: "TavernSign.psd" }).click();
    await page.locator(".diff-image-modes button", { hasText: "Changed pixels" }).click();
    await page.locator(".diff-pixels-summary", { hasText: "pixels changed" }).waitFor();
    await settle(page);
    return page;
  },

  /** An Unreal level's actors, saved one per file, by their names. */
  async actors() {
    const page = await open(fresh().studio);
    await row(page, "Move the fireplace to the back wall, and swap the old bench for a long one").click();
    await page.locator(".details .file-name.actor").first().waitFor();
    await settle(page);
    return page;
  },

  /** Jira issues a commit mentions, with their titles and states. */
  async issues() {
    const studio = fresh().studio;
    git(studio, ["stash", "push", "-q", "--include-untracked"]);
    writeFileSync(join(studio, "Config", "DefaultGame.ini"), "[/Script/EngineSettings.GeneralProjectSettings]\nProjectName=Feast of the Forgotten\nApronPhysics=True\n");
    git(studio, ["commit", "-q", "-am", "FEAST-12: leather apron sways with the barber\n\nCloth physics on the apron, tuned so it doesn't clip the chair. Also tidies FEAST-9."], people.maya);
    const all = [
      { key: "FEAST-12", title: "Barber's apron should be leather", status: "In Review", done: false, url: "https://studio.atlassian.net/browse/FEAST-12" },
      { key: "FEAST-9", title: "Barber clips through the chair", status: "Done", done: true, url: "https://studio.atlassian.net/browse/FEAST-9" },
      { key: "FEAST-23", title: "Tavern sign: add the opening hours", status: "In Progress", done: false, url: "https://studio.atlassian.net/browse/FEAST-23" },
      { key: "FEAST-21", title: "Door creak is too loud", status: "To Do", done: false, url: "https://studio.atlassian.net/browse/FEAST-21" },
    ];
    const page = await open(studio, {
      preview: { issues: { all, mine: ["FEAST-23", "FEAST-21"], user: "Maya Chen" } },
      storage: { [`tributary.issueTracker:${studio}`]: { kind: "jira", site: "https://studio.atlassian.net", keys: ["FEAST"] } },
    });
    await row(page, "FEAST-12: leather apron sways with the barber").click({ button: "right" });
    await page.locator(".menu-item", { hasText: /^New branch, tag or worktree/ }).click();
    await page.locator(".menu-item", { hasText: "New branch here" }).click();
    await page.locator(".dialog select").selectOption("FEAST-23");
    await page.locator(".mentioned-issues").waitFor();
    await settle(page);
    return page;
  },
};
