// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { WslRepository } from "../api/generated";
import { moveRepository, openedThroughLink } from "./movedRepository";
import { useStoredState } from "./settings";

const LINK = "C:\\sources\\notebook";
const INSIDE = "\\\\wsl$\\Debian\\home\\sam\\notebook";
const OTHER = "C:\\sources\\notebook-2";
const wsl: WslRepository = { distro: "Debian", path: "/home/sam/notebook", git: "2.47.3" };

const store = (key: string, value: unknown) => localStorage.setItem(`tributary.${key}`, JSON.stringify(value));
const stored = (key: string): unknown => JSON.parse(localStorage.getItem(`tributary.${key}`) ?? "null");

beforeEach(() => localStorage.clear());

describe("a repository opened through a link into WSL", () => {
  it("is one inside WSL, opened by a path that isn't", () => {
    expect(openedThroughLink(LINK, { path: INSIDE, wsl })).toBe(true);
    expect(openedThroughLink("Z:\\home\\sam\\notebook", { path: INSIDE, wsl })).toBe(true);
    // Opened where it is, or in a folder in it, however Windows writes that.
    expect(openedThroughLink(INSIDE, { path: INSIDE, wsl })).toBe(false);
    expect(openedThroughLink(`${INSIDE}\\docs`, { path: INSIDE, wsl })).toBe(false);
    expect(openedThroughLink("\\\\WSL.localhost\\Debian\\home\\sam\\notebook\\docs", { path: INSIDE, wsl })).toBe(false);
    expect(openedThroughLink("\\\\?\\UNC\\wsl$\\Debian\\home\\sam\\notebook\\", { path: INSIDE, wsl })).toBe(false);
    // Not in WSL: a folder in a repository, say.
    expect(openedThroughLink("C:\\work\\feast\\docs", { path: "C:\\work\\feast", wsl: null })).toBe(false);
  });
});

describe("moving what's kept for a repository to its new path", () => {
  it("moves its own settings, its place and what was last seen of it", () => {
    store(`pins:${LINK}`, ["refs/heads/main"]);
    store(`visibility:${LINK}`, { hidden: ["refs/heads/old"], solo: [] });
    store(`place.${LINK}`, { selectedId: "c1", scrollTop: 40 });
    store(`pins:${OTHER}`, ["refs/heads/other"]);
    moveRepository(LINK, INSIDE);
    expect(stored(`pins:${INSIDE}`)).toEqual(["refs/heads/main"]);
    expect(stored(`visibility:${INSIDE}`)).toEqual({ hidden: ["refs/heads/old"], solo: [] });
    expect(stored(`place.${INSIDE}`)).toEqual({ selectedId: "c1", scrollTop: 40 });
    expect(stored(`pins:${LINK}`)).toBeNull();
    // One whose path only starts the same is another repository.
    expect(stored(`pins:${OTHER}`)).toEqual(["refs/heads/other"]);
  });

  it("keeps what's there already for the new path", () => {
    store(`pins:${LINK}`, ["refs/heads/old"]);
    store(`pins:${INSIDE}`, ["refs/heads/main"]);
    store("commitDrafts", { [LINK]: { summary: "By the link" }, [INSIDE]: { summary: "Inside" } });
    moveRepository(LINK, INSIDE);
    expect(stored(`pins:${INSIDE}`)).toEqual(["refs/heads/main"]);
    expect(stored("commitDrafts")).toEqual({ [LINK]: { summary: "By the link" }, [INSIDE]: { summary: "Inside" } });
  });

  it("moves it in the lists it's in with others", () => {
    store("tabs.list", [{ path: OTHER, name: "notebook-2" }, { path: LINK, name: "notebook" }]);
    store("tabs.active", LINK);
    store("tabs.workspaces", { current: "a", list: [{ id: "b", name: "Work", color: 1, tabs: [{ path: LINK, name: "notebook" }], active: LINK }] });
    store("recentRepositories", [{ path: LINK, name: "notebook", pinned: true }, { path: OTHER, name: "notebook-2" }]);
    store("identities.used", { [LINK]: "work", [OTHER]: "home" });
    store("speed.offered", [LINK]);
    store("customCommands", [{ id: "open", name: "Open", repositories: [OTHER, LINK] }]);
    moveRepository(LINK, INSIDE);
    expect(stored("tabs.list")).toEqual([{ path: OTHER, name: "notebook-2" }, { path: INSIDE, name: "notebook" }]);
    expect(stored("tabs.active")).toBe(INSIDE);
    expect(stored("tabs.workspaces")).toEqual({ current: "a", list: [{ id: "b", name: "Work", color: 1, tabs: [{ path: INSIDE, name: "notebook" }], active: INSIDE }] });
    expect(stored("recentRepositories")).toEqual([{ path: INSIDE, name: "notebook", pinned: true }, { path: OTHER, name: "notebook-2" }]);
    expect(stored("identities.used")).toEqual({ [INSIDE]: "work", [OTHER]: "home" });
    expect(stored("speed.offered")).toEqual([INSIDE]);
    expect(stored("customCommands")).toEqual([{ id: "open", name: "Open", repositories: [OTHER, INSIDE] }]);
  });

  it("lists it once when it was there by both paths", () => {
    store("recentRepositories", [{ path: LINK, name: "notebook", pinned: true }, { path: OTHER, name: "notebook-2" }, { path: INSIDE, name: "notebook" }]);
    store("speed.offered", [INSIDE, LINK]);
    moveRepository(LINK, INSIDE);
    expect(stored("recentRepositories")).toEqual([{ path: INSIDE, name: "notebook", pinned: true }, { path: OTHER, name: "notebook-2" }]);
    expect(stored("speed.offered")).toEqual([INSIDE]);
  });

  it("leaves everything else alone, and what isn't Tributary's", () => {
    const other = { "tributary.zoom": "1.1", "tributary.broken": "{", "someone.else": JSON.stringify([LINK]), [`tributary.pins:${OTHER}`]: "[ 1 ]" };
    for (const [key, value] of Object.entries(other)) localStorage.setItem(key, value);
    moveRepository(LINK, INSIDE);
    for (const [key, value] of Object.entries(other)) expect(localStorage.getItem(key)).toBe(value);
  });

  it("shows at once where such a setting is on screen", () => {
    store("identities.used", { [LINK]: "work" });
    const { result } = renderHook(() => useStoredState<Record<string, string>>("identities.used", {}));
    act(() => moveRepository(LINK, INSIDE));
    expect(result.current[0]).toEqual({ [INSIDE]: "work" });
  });
});
