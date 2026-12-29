import { describe, expect, it } from "vitest";
import { staysHere } from "../../lib/settingsTransfer";
import { settingsIn, stored } from "../../test/storage";
import { REMEMBERED, SETTINGS } from "./known";
import { planImport } from "./plan";
import { REPOSITORY_SETTINGS } from "./repositories";
import { same, type Here } from "./setting";

// The source, as text, to find the settings there are.
const sources = import.meta.glob<string>(["../../**/*.{ts,tsx}", "!../../**/*.test.*", "!../../catalogue/**"], { eager: true, query: "?raw", import: "default" });
const code = Object.values(sources).join("\n");

/** What `name` is, where it's a constant that's a plain value. */
const constant = (name: string) => new RegExp(`const ${name}(?:: \\w+)? = ([^;\\n]+);`).exec(code)?.[1];
/** The value `text` writes out: undefined when it isn't one that JSON can. */
function valueOf(text: string): unknown {
  const written = /^[A-Z][A-Z_]+$/.test(text) ? (constant(text) ?? "") : text;
  try {
    return JSON.parse(written.replace(/(\w+):/g, '"$1":'));
  } catch {
    return undefined;
  }
}

/** Every use of `hook` in the source: the setting's key, and its default as it's written there. */
function uses(hook: string, middle = ""): { key: string; fallback: string }[] {
  const found = code.matchAll(new RegExp(`\\b${hook}(?:<[^(]+>)?\\(([^,()]+),${middle} (.+?)\\);`, "g"));
  return [...found].map(([, key, fallback]) => ({ key: String(valueOf(key)), fallback })).filter(({ key }) => key !== "undefined");
}
const stores = uses("useStoredState");
const forRepositories = uses("useRepoSetting", " [\\w.]+,");
/** The ones with a file of their own here. */
const LISTS = ["appearance", "customCommands", "identities"];
const known = [...SETTINGS.map(({ key }) => key), ...REMEMBERED.map(({ key }) => key), ...LISTS];

const here = (settings: Record<string, unknown> = {}): Here => ({ storage: settingsIn(settings), repositories: [], apps: [], systemDark: true });

describe("the settings importing knows", () => {
  it("are found in the source", () => {
    expect(stores.length).toBeGreaterThan(70);
    expect(stores.map(({ key }) => key)).toEqual(expect.arrayContaining(["zoom", "fetch.auto", "diff.wrap", "identities", "customCommands"]));
    expect(forRepositories.map(({ key }) => key)).toEqual(expect.arrayContaining(["pins", "issueTracker"]));
  });

  it("are all there are, but for the ones that stay on their computer", () => {
    expect([...new Set(stores.map(({ key }) => key))].filter((key) => !known.includes(key) && !staysHere(key))).toEqual([]);
    const repositories = REPOSITORY_SETTINGS.map(({ name }) => name);
    expect([...new Set(forRepositories.map(({ key }) => key))].filter((name) => !repositories.includes(name) && !staysHere(`${name}:/work/notebook`))).toEqual([]);
  });

  it("are listed once, and none of them stays on its computer", () => {
    expect(known.length).toBe(new Set(known).size);
    expect(known.filter(staysHere)).toEqual([]);
  });

  it("start as they do in the app", () => {
    const checked = SETTINGS.flatMap(({ key, fallback }) => {
      const defaults = stores.filter((use) => use.key === key).map((use) => valueOf(use.fallback)).filter((value) => value !== undefined);
      return defaults.map((value) => ({ key, same: same(value, fallback), value, fallback }));
    });
    expect(checked.length).toBeGreaterThan(50);
    expect(checked.filter((one) => !one.same)).toEqual([]);
  });

  it("take their own default, and say nothing changes with it", () => {
    for (const { key, fallback, read, changes } of SETTINGS) {
      if (fallback === null) continue;
      expect([key, same(read(fallback, fallback), fallback)]).toEqual([key, true]);
      expect([key, changes(fallback as never, fallback as never, here())]).toEqual([key, []]);
    }
  });

  it("don't take a value they can't have", () => {
    // From a file that was changed by hand, or a later version's.
    const wrong = [{ no: 1 }, "no such choice", -5, null, [1, 2]];
    // Free text, which any words are, and lists and objects of whatever their parts are.
    const loose = ["details.tab", "accounts.gitlab.host", "apps.editor", "apps.terminal", "details.folded", "changes.all", "columns", "sidebar.collapsed", "columns.shown", "ai.setup", "sidebar.width", "details.width", "details.changesWidth"];
    for (const { key, fallback, read } of SETTINGS) {
      if (loose.includes(key)) continue;
      expect([key, wrong.map((value) => read(value, fallback))]).toEqual([key, wrong.map(() => undefined)]);
    }
  });

  it("have words for each change, both ways", () => {
    const file = {
      "tours.off": true,
      "files.largeMB": 25,
      "history.minutes": 0,
      "prune.idleMonths": 3,
      "fetch.minutes": 15,
      "schedule.time": "08:30",
      "sidebar.hiddenSections": ["tags"],
      "accounts.forgejo.servers": ["codeberg.org", "git.example.com"],
      "accounts.gitlab.host": "gitlab.example.com",
      "forks.auto": ["maya/notebook", "github.com/maya/studio"],
      zoom: 1.25,
      "drops.branch": "squash",
      "files.sort": { by: "size", reversed: true },
    };
    const lines = planImport(stored(file), here(), new Set()).kinds.flatMap(({ id, changes }) => changes.map(({ label, from, to }) => `${id}: ${label}: ${from} → ${to}`));
    expect(lines).toEqual([
      "appearance: Zoom: 100% → 125%",
      "sidebar: Tags: On → Off",
      "general: Offer tours: On → Off",
      "general: When you drop a branch on a commit: Show the choices → Squash it into the checked-out branch",
      "general: Old branches to prune: None → No commits for 3 months",
      "accounts: GitLab server: gitlab.com → gitlab.example.com",
      "accounts: Forgejo and Gitea servers: None → Codeberg and git.example.com",
      "forks: Forks with Auto on: None → notebook and studio",
      "fetching: How often: Every 5 minutes → Every 15 minutes",
      "fetching: Fetches at: 07:00 → 08:30",
      "history: Keep snapshots of your changes: Every 10 minutes → Never",
      "files: Warn about big files outside Git LFS: Bigger than 10 MB → Bigger than 25 MB",
      "layout: Sort the files: Path → Size · Smallest first",
    ]);
    // What they are now is what they'd be again, going back.
    const back = planImport(stored(Object.fromEntries(Object.keys(file).map((key) => [key, SETTINGS.find((setting) => setting.key === key)!.fallback]))), here(file), new Set());
    // The lists of yours only get longer, so those have nothing to go back to.
    expect(back.changed).toBe(lines.length - 2);
  });
});

describe("the columns and the AI setup", () => {
  const changesOf = (file: Record<string, unknown>, settings: Record<string, unknown> = {}) => planImport(stored(file), here(settings), new Set());

  it("take the parts the file has, and leave the others", () => {
    const plan = changesOf({ "columns.shown": { sha: true, dateFormat: "exact", labels: "sideways" } }, { "columns.shown": { author: true, date: true, sha: false, dateFormat: "relative", dateKind: "committed", labels: "under" } });
    expect(plan.writes.get("columns.shown")).toEqual({ author: true, date: true, sha: true, dateFormat: "exact", dateKind: "committed", labels: "under", checks: true });
    expect(plan.kinds.map(({ id, changes }) => [id, changes.map(({ label }) => label)])).toEqual([["commitList", ["Columns", "Dates"]]]);
  });

  it("say which AI writes, where it is and which model", () => {
    const plan = changesOf({ "ai.setup": { provider: "ollama", model: "llama3", address: "http://localhost:11434" } });
    expect(plan.kinds.map(({ id }) => id)).toEqual(["ai"]);
    expect(plan.kinds[0].changes.map(({ to }) => to)).toEqual(expect.arrayContaining(["llama3", "http://localhost:11434"]));
  });
});

describe("the settings that only remember what's been seen", () => {
  it("come along with something else, never on their own, and nothing's said of them", () => {
    const seen = { "tours.seen": ["start", "graph"], "ai.offered": true, "settings.repository": "https://git.example.com/maya/settings.git" };
    expect(planImport(stored(seen), here(), new Set()).writes.size).toBe(0);
    const plan = planImport(stored({ ...seen, zoom: 1.1 }), here({ "tours.seen": ["graph", "stash"] }), new Set());
    expect(plan.kinds.map(({ id }) => id)).toEqual(["appearance"]);
    expect(Object.fromEntries(plan.writes)).toEqual({ zoom: 1.1, "tours.seen": ["graph", "stash", "start"], "ai.offered": true, "settings.repository": "https://git.example.com/maya/settings.git" });
  });

  it("don't take the place of the repository the settings here are exported to", () => {
    const plan = planImport(stored({ zoom: 1.1, "settings.repository": "https://git.example.com/other.git" }), here({ "settings.repository": "https://git.example.com/mine.git" }), new Set());
    expect([...plan.writes.keys()]).toEqual(["zoom"]);
  });
});
