// @vitest-environment happy-dom
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContextMenu, type MenuItem } from "../components/ContextMenu";
import { act, person, render, screen } from "../test/interface";
import { item } from "../test/menus";
import { useContextMenu } from "./useMenus";

const focused = () => document.activeElement?.closest(".menu-item")?.querySelector(".menu-label")?.textContent;
const pick = vi.fn();
beforeEach(() => {
  pick.mockReset();
});

/** The app with its one menu, as AppOverlays draws it, and something else in it that changes. */
let refresh: () => void;
let show: (items: MenuItem[]) => void;
function App() {
  const [, setCount] = useState(0);
  const menu = useContextMenu();
  refresh = () => setCount((count) => count + 1);
  show = (items) => menu.show(20, 20, items);
  return menu.menu && <ContextMenu x={menu.menu.x} y={menu.menu.y} items={menu.menu.items} shown={menu.menu} onClose={menu.close} />;
}

const BRANCH = [item("Check out feature/sync"), item("Copy name"), item("Delete feature/sync…")];

describe("the app's right-click menu", () => {
  it("keeps its highlight when the app is drawn again behind it", async () => {
    const you = person();
    render(<App />);
    await you.click(document.body);
    act(() => show(BRANCH));
    await you.keyboard("{ArrowDown}{ArrowDown}");
    act(() => refresh());
    expect(focused()).toBe("Copy name");
    await you.keyboard("{ArrowDown}");
    act(() => refresh());
    expect(focused()).toBe("Delete feature/sync…");
  });

  it("starts at the top of the menu an item opens in its place (a commit's other labels)", async () => {
    const you = person();
    render(<App />);
    await you.keyboard("{F10}");
    act(() => show([item("main"), item("feature/sync", { onSelect: () => show(BRANCH) })]));
    await you.keyboard("{ArrowDown}{Enter}");
    expect(screen.getAllByRole("menuitem").map((entry) => entry.textContent)).toEqual(BRANCH.map((entry) => entry.label));
    expect(focused()).toBe("Check out feature/sync");
    await you.keyboard("{ArrowDown}");
    act(() => refresh());
    expect(focused()).toBe("Copy name");
  });

  it("starts afresh each time it's opened", async () => {
    const you = person();
    render(<App />);
    await you.keyboard("{F10}");
    act(() => show(BRANCH));
    await you.keyboard("{ArrowDown}{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    act(() => show(BRANCH));
    expect(focused()).toBe("Check out feature/sync");
  });
});
