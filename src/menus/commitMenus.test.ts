import { describe, expect, it } from "vitest";
import type { CommitRow } from "../api";
import type { CustomCommand } from "../lib/customCommands";
import { commitMenu } from "./commitMenus";
import { flatItems } from "./groups";
import { pillMenu } from "./labelMenus";
import { branch, check, commit, context, deploy, elsewhere, expectTidy, exported, find, inside, labels, linesAbove, older, release, withCommands } from "../test/menus";

describe("a commit's menu, grouped", () => {
  it("keeps what's used most at the top, and folds the rest into a few rows", () => {
    const { ctx } = context({ staged: 1 });
    const items = commitMenu(ctx, older);
    expect(labels(items)).toEqual([
      "Copy SHA",
      "Check out this commit (detached)",
      "New branch, tag or worktree",
      "Move a branch here",
      "Cherry-pick onto main",
      "Rebase main onto this commit",
      "Revert this commit",
      "Compare with main",
      "Find what broke since this commit (bisect)…",
      "Change this commit",
      "Highlight",
      "Save or copy as a patch",
      "Reset main to here",
    ]);
    expect(linesAbove(items)).toEqual(["Check out this commit (detached)", "Cherry-pick onto main", "Change this commit"]);
    expectTidy(items);
  });

  it("puts each run of items in its row, in order", () => {
    const items = commitMenu(context({ staged: 1 }).ctx, older);
    expect(labels(inside(items, "New branch, tag or worktree"))).toEqual(["New branch here…", "New tag here…", "New worktree here…"]);
    const change = inside(items, "Change this commit");
    expect(labels(change)).toEqual([
      "Edit this commit's message…",
      "Edit this commit's contents…",
      "Fix up this commit with the staged changes (1 file)",
      "Split this commit in two…",
      "Interactive rebase of the 0 commits after this…",
    ]);
    expect(linesAbove(change)).toEqual(["Interactive rebase of the 0 commits after this…"]);
    expect(labels(inside(items, "Highlight"))).toEqual(["Highlight history up to here", "Highlight Priya Nair's commits"]);
    expect(labels(inside(items, "Save or copy as a patch"))).toEqual(["Save as a patch…", "Copy as a patch"]);
    const reset = inside(items, "Reset main to here");
    expect(labels(reset)).toEqual(["Soft reset main to this commit", "Hard reset main to this commit…"]);
    expect(reset[1].danger).toBe(true);
  });

  it("does what it did before from inside the submenus", () => {
    const { ctx, ran, opened, calls } = context({ staged: 1 });
    const items = commitMenu(ctx, older);
    find(inside(items, "New branch, tag or worktree"), "New branch here…").onSelect();
    find(inside(items, "New branch, tag or worktree"), "New tag here…").onSelect();
    find(inside(items, "New branch, tag or worktree"), "New worktree here…").onSelect();
    find(inside(items, "Reset main to here"), "Hard reset main to this commit…").onSelect();
    expect(opened).toEqual([
      { kind: "newBranch", target: older },
      { kind: "tag", target: older },
      { kind: "newWorktree", start: older },
      { kind: "reset", target: older },
    ]);
    find(inside(items, "Change this commit"), "Edit this commit's contents…").onSelect();
    find(inside(items, "Change this commit"), "Fix up this commit with the staged changes (1 file)").onSelect();
    find(inside(items, "Reset main to here"), "Soft reset main to this commit").onSelect();
    expect(ran).toEqual([
      { kind: "editContents", id: older.id },
      { kind: "fixupInto", id: older.id },
      { kind: "resetSoft", id: older.id },
    ]);
    find(inside(items, "Change this commit"), "Edit this commit's message…").onSelect();
    find(inside(items, "Highlight"), "Highlight history up to here").onSelect();
    find(inside(items, "Highlight"), "Highlight Priya Nair's commits").onSelect();
    expect(calls).toEqual(["editMessage", "focus", "focusAuthor"]);
  });

  it("loses nothing: every item of the long menu is still in it", () => {
    const all = labels(flatItems(commitMenu(context({ staged: 1 }).ctx, older))).filter((label) => !["feature/export", "feature/sync"].includes(label));
    expect([...all].sort()).toEqual(
      [
        "Copy SHA",
        "Check out this commit (detached)",
        "New worktree here…",
        "Cherry-pick onto main",
        "Rebase main onto this commit",
        "Revert this commit",
        "Highlight history up to here",
        "Compare with main",
        "Highlight Priya Nair's commits",
        "Edit this commit's message…",
        "Edit this commit's contents…",
        "Interactive rebase of the 0 commits after this…",
        "Find what broke since this commit (bisect)…",
        "Fix up this commit with the staged changes (1 file)",
        "Split this commit in two…",
        "New branch here…",
        "New tag here…",
        "Save as a patch…",
        "Copy as a patch",
        "Soft reset main to this commit",
        "Hard reset main to this commit…",
      ].sort(),
    );
  });

  it("opens Change this commit even when nothing in it can be done, so it says why", () => {
    const items = commitMenu(context({ head: null, rewritable: "check out a branch first" }).ctx, older);
    const change = find(items, "Change this commit");
    expect(change.disabled).toBe(false);
    expect(change.submenu!.every((entry) => entry.disabled)).toBe(true);
    expect(change.submenu!.every((entry) => entry.label.endsWith(": check out a branch first"))).toBe(true);
    expect(labels(items)).toContain("Reset HEAD to here");
  });

  it("opens the patch row for a merge commit too, where saving says why it can't", () => {
    const merge = commit("dddd1111", { parents: ["a", "b"] });
    const patch = find(commitMenu(context().ctx, merge), "Save or copy as a patch");
    expect(patch.disabled).toBe(false);
    expect(patch.submenu!.every((entry) => entry.disabled)).toBe(true);
  });

  it("can't open Reset when neither reset can be done", () => {
    const items = commitMenu(context({ canChange: false }).ctx, older);
    expect(find(items, "Reset main to here").disabled).toBe(true);
    expect(find(items, "New branch, tag or worktree").disabled).toBe(true);
    expect(find(items, "Highlight").disabled).toBe(false);
  });

  it("keeps the bisect answers at the top level while bisecting, after a line", () => {
    const items = commitMenu(context({ bisect: true }).ctx, older);
    const at = labels(items).indexOf("Bisect: this one is good");
    expect(at).toBeGreaterThan(labels(items).indexOf("Compare with main"));
    expect(items[at].separated).toBe(true);
    expect(labels(items).slice(at, at + 3)).toEqual(["Bisect: this one is good", "Bisect: this one is bad", "Bisect: skip this one"]);
    expect(labels(items)).not.toContain("Find what broke since this commit (bisect)…");
    expectTidy(items);
  });

  it("keeps Open on GitHub, Show checks and checking out its branches at the top level", () => {
    const { ctx, calls } = context({ webRemote: true, hasChecks: true });
    const items = commitMenu(ctx, exported);
    expect(labels(items).slice(0, 5)).toEqual(["Copy SHA", "Open on GitHub", "Show checks", "Check out feature/export", "New branch, tag or worktree"]);
    expect(linesAbove(items)[0]).toBe("Check out feature/export");
    find(items, "Show checks").onSelect();
    expect(calls).toEqual(["showChecks"]);
    expectTidy(items);
  });
});

describe("custom commands in the menus", () => {
  it("aren't there without them, so other menus stay as they were", () => {
    const { ctx } = context();
    expect(labels(commitMenu(ctx, exported))).not.toContain("Custom commands");
    expect(labels(pillMenu(ctx, branch("feature/export", true), exported))).not.toContain("Custom commands");
  });

  it("offer to set one up when there are none for the menu, after a line at the end", () => {
    const { ctx, asked } = withCommands([deploy]);
    const items = commitMenu(ctx, exported);
    const last = items[items.length - 1];
    expect(last.label).toBe("Set up a custom command…");
    expect(last.separated).toBe(true);
    last.onSelect();
    expect(asked).toEqual(["add commit"]);
    expectTidy(items);
  });

  it("put a commit's commands in a submenu, each showing what it would run, with Edit after a line", () => {
    const { ctx, picked, asked } = withCommands([check, release, deploy, elsewhere]);
    const items = commitMenu(ctx, older);
    expect(items[items.length - 1].label).toBe("Custom commands");
    expect(items[items.length - 1].separated).toBe(true);
    const custom = inside(items, "Custom commands");
    // Only those for the commit menu in this repository, and "…" on one that asks first.
    expect(labels(custom)).toEqual(["Check this commit", "Start a release…", "Edit custom commands…"]);
    expect(linesAbove(custom)).toEqual(["Edit custom commands…"]);
    // The SHA short under its name, as everywhere else, and all of it when the pointer rests on it.
    expect(find(custom, "Check this commit").detail).toBe(`npm run check -- ${older.id.slice(0, 7)}`);
    expect(find(custom, "Check this commit").title).toBe(`npm run check -- ${older.id}`);
    // Longer than fits: cut in the middle.
    expect(find(custom, "Start a release…").detail).toBe("./tools/deploy.sh … git@github.com:acme-studio/notebook.git");
    expect(find(custom, "Start a release…").title).toBe("./tools/deploy.sh <Version> git@github.com:acme-studio/notebook.git");
    find(custom, "Check this commit").onSelect();
    expect(picked).toEqual([{ command: "check", target: { kind: "commit", sha: older.id } }]);
    find(custom, "Edit custom commands…").onSelect();
    expect(asked).toEqual(["manage"]);
    expectTidy(items);
  });

  it("put a branch's commands in a submenu at the end, as in a commit's menu, filled in with that branch", () => {
    const { ctx, picked } = withCommands([deploy, release]);
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    expect(items[items.length - 1].label).toBe("Custom commands");
    expect(items[items.length - 1].separated).toBe(true);
    expect(items[items.length - 2].label).toBe("Copy branch name");
    const custom = inside(items, "Custom commands");
    expect(find(custom, "Deploy to staging").detail).toBe("./tools/deploy.sh staging feature/export");
    find(custom, "Deploy to staging").onSelect();
    expect(picked[0]).toEqual({ command: "deploy", target: { kind: "branch", branch: "feature/export", sha: exported.id, remote: "origin" } });
    expectTidy(items);
  });

  it("give a remote branch's name without its remote, and that remote", () => {
    const { ctx, picked } = withCommands([deploy]);
    const remoteOnly = commit("f2f2f2f2", { refs: [{ kind: "remote", name: "origin/feature/sync-later", current: false }] as CommitRow["refs"] });
    const custom = inside(pillMenu(ctx, { ...branch("origin/feature/sync-later", false), remotes: ["origin"] }, remoteOnly), "Custom commands");
    expect(find(custom, "Deploy to staging").detail).toBe("./tools/deploy.sh staging feature/sync-later");
    find(custom, "Deploy to staging").onSelect();
    expect(picked[0].target).toEqual({ kind: "branch", branch: "feature/sync-later", sha: remoteOnly.id, remote: "origin" });
  });

  it("use the remote a branch tracks", () => {
    const { ctx, picked } = withCommands([deploy]);
    const tracking = commit("abab1212", { refs: [{ kind: "branch", name: "feature/fork-work", current: false, upstream: "fork/feature/fork-work" }] as CommitRow["refs"] });
    ctx.snapshot = { ...ctx.snapshot, remotes: ["origin", "fork"], commits: [...ctx.snapshot.commits, tracking] };
    find(inside(pillMenu(ctx, branch("feature/fork-work", true), tracking), "Custom commands"), "Deploy to staging").onSelect();
    expect(picked[0].target).toMatchObject({ branch: "feature/fork-work", remote: "fork" });
  });

  it("are last in every menu they're in: a commit's, a branch's, a remote branch's, and with none set up", () => {
    const { ctx } = withCommands([deploy, check]);
    const remoteOnly = commit("f2f2f2f2", { refs: [{ kind: "remote", name: "origin/feature/sync-later", current: false }] as CommitRow["refs"] });
    for (const items of [
      commitMenu(ctx, older),
      pillMenu(ctx, branch("feature/export", true), exported),
      pillMenu(ctx, { ...branch("origin/feature/sync-later", false), remotes: ["origin"] }, remoteOnly),
    ]) {
      expect(items[items.length - 1].label).toBe("Custom commands");
      expect(items[items.length - 1].separated).toBe(true);
    }
    const none = withCommands([check]).ctx;
    const items = pillMenu(none, branch("feature/export", true), exported);
    expect(items[items.length - 1].label).toBe("Set up a custom command…");
    expect(items[items.length - 1].separated).toBe(true);
  });

  it("cut a long command line in the middle, with all of it when the pointer rests on it", () => {
    const long: CustomCommand = {
      ...check,
      program: "wsl.exe",
      args: ["-d", "Ubuntu-24.04", "--cd", "C:\\sources\\release-buddy", "--exec", "bash", "/home/fabio/sources/git-tools/Taggle/taggle.sh", ".", "{sha}", "--dry-run"],
    };
    const { ctx } = withCommands([long]);
    const item = find(inside(commitMenu(ctx, older), "Custom commands"), "Check this commit");
    expect(item.detail).toBe(`wsl.exe -d Ubuntu-24.04 … Taggle/taggle.sh . ${older.id.slice(0, 7)} --dry-run`);
    expect(String(item.detail).length).toBeLessThanOrEqual(64);
    expect(item.title).toBe(`wsl.exe -d Ubuntu-24.04 --cd C:\\sources\\release-buddy --exec bash /home/fabio/sources/git-tools/Taggle/taggle.sh . ${older.id} --dry-run`);
  });

  it("put one set to be in the menu itself before the submenu, by its name only, with what it runs on hover", () => {
    const { ctx, picked } = withCommands([{ ...deploy, direct: true }, release]);
    const items = pillMenu(ctx, branch("feature/export", true), exported);
    const at = labels(items).indexOf("Deploy to staging");
    expect(at).toBe(items.length - 2);
    expect(items[at].separated).toBe(true);
    expect(items[at].detail).toBeUndefined();
    expect(items[at].title).toBe("./tools/deploy.sh staging feature/export");
    items[at].onSelect();
    expect(picked[0]).toEqual({ command: "deploy", target: { kind: "branch", branch: "feature/export", sha: exported.id, remote: "origin" } });
    // The others stay under Custom commands.
    expect(items[items.length - 1].separated).toBeFalsy();
    expect(labels(inside(items, "Custom commands"))).toEqual(["Start a release…", "Edit custom commands…"]);
    // Only in the menus it's offered in.
    expect(labels(commitMenu(ctx, older))).not.toContain("Deploy to staging");
    expectTidy(items);
  });

  it("keep Edit custom commands… in the submenu when every command is in the menu itself", () => {
    const { ctx } = withCommands([{ ...check, direct: true }]);
    const items = commitMenu(ctx, older);
    expect(labels(items).slice(-2)).toEqual(["Check this commit", "Custom commands"]);
    const custom = inside(items, "Custom commands");
    expect(labels(custom)).toEqual(["Edit custom commands…"]);
    expect(linesAbove(custom)).toEqual([]);
  });

  it("say why one in the menu itself can't run", () => {
    const { ctx } = withCommands([{ ...check, args: ["{branch}"], direct: true }], { head: null });
    const item = find(commitMenu(ctx, older), "Check this commit");
    expect(item.disabled).toBe(true);
    expect(item.detail).toBe("Needs a branch checked out");
  });

  it("can't run one that needs a value that isn't there, and say why", () => {
    const { ctx } = withCommands([{ ...check, args: ["{branch}"] }], { head: null });
    const custom = inside(commitMenu(ctx, older), "Custom commands");
    const item = find(custom, "Check this commit");
    expect(item.disabled).toBe(true);
    expect(item.detail).toBe("Needs a branch checked out");
  });

  it("stay there when nothing can be changed: they're the person's own", () => {
    const { ctx } = withCommands([check]);
    const items = commitMenu(ctx, older);
    expect(find(inside(items, "Custom commands"), "Check this commit").disabled).toBe(false);
    const locked = commitMenu(withCommands([check], { canChange: false }).ctx, older);
    expect(find(locked, "Custom commands").disabled).toBeFalsy();
    expect(find(inside(locked, "Custom commands"), "Check this commit").disabled).toBe(false);
  });
});
