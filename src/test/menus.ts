// What the menu tests share: finding items in a menu, checking it's tidy, and the commits, branches and custom commands they're opened on.
import { expect } from "vitest";
import type { Action, CommitRow, RepoSnapshot, WebHost, WorktreeStatus } from "../api";
import type { MenuItem } from "../components/ContextMenu";
import type { CommandTarget, CustomCommand } from "../lib/customCommands";
import type { RefPill } from "../lib/refs";
import type { MenuContext, OpenDialog } from "../menus/context";

export const item = (label: string, more: Partial<MenuItem> = {}): MenuItem => ({ label, onSelect: () => {}, ...more });
export const labels = (items: MenuItem[]) => items.map((entry) => entry.label);
export const find = (items: MenuItem[], label: string) => {
  const found = items.find((entry) => entry.label === label);
  if (!found) throw new Error(`no "${label}" in ${JSON.stringify(labels(items))}`);
  return found;
};
/** The items a row opens beside it. */
export const inside = (items: MenuItem[], label: string) => {
  const submenu = find(items, label).submenu;
  if (!submenu) throw new Error(`"${label}" doesn't open a submenu`);
  return submenu;
};
/** Where the lines are: the labels of the items with a line above them. */
export const linesAbove = (items: MenuItem[]) => items.filter((entry) => entry.separated).map((entry) => entry.label);

/** Every menu and submenu in `items`, the top one first. */
function everyMenu(items: MenuItem[]): MenuItem[][] {
  return [items, ...items.flatMap((entry) => (entry.submenu ? everyMenu(entry.submenu) : []))];
}

/** What every grouped menu keeps to: no line at a menu's top, no submenu of one item. */
export function expectTidy(items: MenuItem[]) {
  for (const menu of everyMenu(items)) {
    expect(menu[0]?.separated ?? false, `a line above "${menu[0]?.label}", at the top`).toBeFalsy();
    const names = labels(menu);
    expect(new Set(names).size, `the same item twice in ${JSON.stringify(names)}`).toBe(names.length);
  }
  for (const entry of items) {
    if (entry.submenu && !entry.label.startsWith("Push ") && entry.label !== "Move a branch here") {
      expect(entry.submenu.length, `"${entry.label}" opens a submenu of one`).toBeGreaterThan(1);
    }
  }
}

// ---------- the menus themselves ----------

export const commit = (id: string, more: Partial<CommitRow> = {}) =>
  ({ id, kind: "commit", summary: "Export a whole notebook as a zip", authorName: "Sam Okafor", authorEmail: "sam@example.com", parents: ["p"], refs: [], ...more }) as unknown as CommitRow;

export const HEAD = "8257b84aaaaaaa";
export const exported = commit("e1e1e1e1e1e1", { refs: [{ kind: "branch", name: "feature/export", current: false }] as CommitRow["refs"] });
export const older = commit("c0ffee00c0ffee", { summary: "Use the editor kit's faster rendering", authorName: "Priya Nair", authorEmail: "priya@example.com" });

/** Where `origin` is, on each kind of site. */
const ORIGINS: Record<WebHost, string> = {
  github: "https://github.com/acme-studio/notebook",
  gitlab: "https://gitlab.com/acme-studio/notebook",
  bitbucket: "https://bitbucket.org/acme-studio/notebook",
  gitea: "https://codeberg.org/acme-studio/notebook",
  other: "https://git.acme.example/acme-studio/notebook",
};

export function context(options: { canChange?: boolean; head?: string | null; bisect?: boolean; staged?: number; hasChecks?: boolean; webRemote?: boolean | WebHost; rewritable?: CommitRow[] | string; worktree?: WorktreeStatus; beforeHead?: boolean } = {}) {
  const ran: Action[] = [];
  const opened: OpenDialog[] = [];
  const calls: string[] = [];
  const headBranch = options.head === undefined ? "main" : options.head;
  const webHost = options.webRemote === true || !options.webRemote ? "github" : options.webRemote;
  const snapshot = {
    path: "/work/notebook",
    bare: false,
    headBranch,
    headCommit: HEAD,
    operation: null,
    worktree: options.worktree ?? (options.staged ? { staged: Array.from({ length: options.staged }, (_, i) => ({ path: `f${i}` })), unstaged: [], conflicts: [] } : null),
    remotes: ["origin"],
    webRemotes: options.webRemote ? [{ name: "origin", host: webHost, url: ORIGINS[webHost] }] : [],
    upstream: null,
    commits: [commit(HEAD, { refs: [{ kind: "branch", name: "main", current: true }] as CommitRow["refs"] }), exported],
    unlisted: [],
    paths: [],
    bisect: options.bisect ? { good: [], bad: [], skipped: [] } : null,
  } as unknown as RepoSnapshot;
  const ctx = {
    snapshot,
    canChange: options.canChange ?? true,
    localBranches: new Set(["main", "feature/export", "feature/sync"]),
    branchSyncs: new Map(),
    pushDestinations: () => [],
    run: (action: Action) => ran.push(action),
    open: (dialog: OpenDialog) => opened.push(dialog),
    requests: null,
    showRequest: () => {},
    showRewrite: () => calls.push("showRewrite"),
    hasChecks: () => options.hasChecks ?? false,
    showChecks: () => calls.push("showChecks"),
    editMessage: () => calls.push("editMessage"),
    stackOf: () => undefined,
    focus: () => calls.push("focus"),
    focusAuthor: () => calls.push("focusAuthor"),
    visibility: { solo: [], hidden: [] },
    setHidden: (_names: string[], hidden: boolean) => calls.push(hidden ? "hide" : "show"),
    solo: () => calls.push("solo"),
    pins: [],
    togglePin: () => calls.push("pin"),
    protectedBranches: ["main"],
    toggleProtected: (name: string) => calls.push(`protect ${name}`),
    rewritable: () => options.rewritable ?? [],
    squashable: () => "not here",
    squash: () => {},
    beforeHead: () => options.beforeHead ?? true,
    reaches: () => undefined,
    moveBranch: () => {},
    openUrl: () => calls.push("openUrl"),
    worktrees: [],
    openWorktree: () => {},
    compare: () => calls.push("compare"),
    notify: () => {},
  } as unknown as MenuContext;
  return { ctx, ran, opened, calls };
}

export const branch = (name: string, local: boolean, more: Partial<RefPill> = {}): RefPill => ({ key: `branch:${name}`, name, kind: "branch", local, remotes: local ? ["origin"] : [], current: false, ...more });

// ---------- custom commands in them ----------

export const deploy: CustomCommand = {
  id: "deploy",
  name: "Deploy to staging",
  kind: "run",
  program: "./tools/deploy.sh",
  args: ["staging", "{branch}"],
  places: ["branch", "palette"],
  repositories: [],
  quiet: false,
  direct: false,
  confirm: true,
};
export const check: CustomCommand = { ...deploy, id: "check", name: "Check this commit", program: "npm", args: ["run", "check", "--", "{sha}"], places: ["commit"] };
export const release: CustomCommand = { ...deploy, id: "release", name: "Start a release", args: ["{ask:Version}", "{remote}"], places: ["commit", "branch"] };
export const elsewhere: CustomCommand = { ...deploy, id: "website", name: "Publish the website", places: ["commit", "branch"], repositories: ["/work/website"] };

/** A menu's context with custom commands, and what was asked of them. */
export function withCommands(list: CustomCommand[], options: Parameters<typeof context>[0] = {}) {
  const made = context(options);
  const picked: { command: string; target: CommandTarget }[] = [];
  const asked: string[] = [];
  made.ctx.customCommands = {
    list,
    addresses: { origin: "git@github.com:acme-studio/notebook.git" },
    pick: (command, target) => picked.push({ command: command.id, target }),
    add: (place) => asked.push(`add ${place}`),
    manage: () => asked.push("manage"),
  };
  return { ...made, picked, asked };
}
