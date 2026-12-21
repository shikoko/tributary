// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { RepoSnapshot } from "../api";
import type { Tab } from "../components/TabBar";
import { loadRecent } from "../lib/recent";
import { act } from "../test/interface";
import { useRepository, type RepositoryEvents } from "./useRepository";

const api = vi.hoisted(() => ({ openRepository: vi.fn() }));
vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), ...api, startupFolders: () => new Promise(() => {}) }));
vi.mock("./window", () => ({ setWindowTitle: () => {} }));

const LINK = "C:\\sources\\notebook";
const INSIDE = "\\\\wsl$\\Debian\\home\\sam\\notebook";
const other: Tab = { path: "C:\\work\\feast", name: "feast" };
const inside = { path: INSIDE, name: "notebook", headBranch: "main", commits: [], paths: [], only: [], worktree: null, wsl: { distro: "Debian", path: "/home/sam/notebook", git: "2.47.3" } } as unknown as RepoSnapshot;
const events = { opened: vi.fn(), shown: vi.fn(), closed: vi.fn(), notify: vi.fn() } satisfies RepositoryEvents;

/** The tabs after opening `path` with these open, and the path of the one shown. */
async function opened(path: string, tabs: Tab[]) {
  const setActiveTab = vi.fn();
  const { result } = renderHook(() =>
    useRepository({ setTabs: (update) => (tabs = update(tabs)), setActiveTab, firstParentOnly: false, onlyPaths: { current: [] }, onlyIds: { current: [] }, events }),
  );
  await act(() => result.current.load(path, "open"));
  return { tabs, active: setActiveTab.mock.lastCall?.[0] };
}

beforeEach(() => {
  localStorage.clear();
  for (const fake of Object.values(events)) fake.mockReset();
  api.openRepository.mockReset().mockResolvedValue(inside);
});

it("opens a link into WSL where it leads, with what was kept by the link", async () => {
  const visibility = { hidden: ["refs/heads/old"], solo: [] };
  const place = { selectedId: "c1", scrollTop: 40 };
  localStorage.setItem(`tributary.visibility:${LINK}`, JSON.stringify(visibility));
  localStorage.setItem(`tributary.place.${LINK}`, JSON.stringify(place));
  localStorage.setItem("tributary.recentRepositories", JSON.stringify([{ ...other }, { path: LINK, name: "notebook", pinned: true }]));

  const { tabs, active } = await opened(LINK, [{ path: LINK, name: "notebook" }, other]);
  expect(tabs).toEqual([{ path: INSIDE, name: "notebook" }, other]);
  expect(active).toBe(INSIDE);
  expect(events.opened).toHaveBeenCalledExactlyOnceWith(inside, place, LINK);
  // Hidden branches stay hidden, in the first load and in the one with the changes.
  expect(api.openRepository.mock.calls.map((call) => call[4])).toEqual([visibility, visibility]);
  expect(loadRecent().map(({ path, pinned }) => ({ path, pinned }))).toEqual([{ path: INSIDE, pinned: true }, { path: other.path, pinned: undefined }]);
});

it("keeps one tab when it was open by the link and by its path", async () => {
  const { tabs } = await opened(LINK, [{ path: LINK, name: "notebook" }, other, { path: INSIDE, name: "notebook" }]);
  expect(tabs).toEqual([{ path: INSIDE, name: "notebook" }, other]);
});

it("moves nothing for a repository opened by its path, or by a folder in it", async () => {
  localStorage.setItem(`tributary.pins:${INSIDE}\\docs`, "[1]");
  expect((await opened(INSIDE, [other])).tabs).toEqual([other, { path: INSIDE, name: "notebook" }]);
  await opened(`${INSIDE}\\docs`, []);
  expect(events.opened.mock.calls.map((call) => call[2])).toEqual([null, null]);
  expect(localStorage.getItem(`tributary.pins:${INSIDE}\\docs`)).toBe("[1]");
});
