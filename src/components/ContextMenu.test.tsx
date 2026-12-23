// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { cleanup, person, render, screen, waitFor } from "../test/interface";
import { noted } from "../menus/groups";
import { item } from "../test/menus";
import { ContextMenu, type MenuItem, type MenuNote } from "./ContextMenu";

const NOTE: MenuNote = { label: "develop is protected", detail: "Can't be deleted.", icon: null };
const pick = vi.fn();
const ITEMS: MenuItem[] = [
  item("Check out develop", { onSelect: () => pick("checkout") }),
  item("Push develop to origin", { onSelect: () => pick("push") }),
  item("Merge into main", { separated: true, submenu: [item("Merge", { onSelect: () => pick("merge") }), item("Squash")] }),
  item("Delete develop… (protected)", { disabled: true, onSelect: () => pick("delete") }),
];

function draw(items: MenuItem[]) {
  pick.mockReset();
  const onClose = vi.fn();
  render(<ContextMenu x={10} y={10} items={items} onClose={onClose} />);
  return { onClose, menu: screen.getAllByRole("menu")[0] };
}
/** The highlighted item, or undefined when only the menu itself has the focus. */
const focused = () => document.activeElement?.closest(".menu-item")?.querySelector(".menu-label")?.textContent;

describe("a menu with a note at its top", () => {
  it("says it first, above a line, and describes the menu with it", () => {
    const { menu } = draw(noted(NOTE, ITEMS));
    const note = screen.getByText("develop is protected").closest(".menu-note")!;
    expect(note.textContent).toBe("develop is protectedCan't be deleted.");
    expect(menu.textContent!.startsWith("develop is protected")).toBe(true);
    expect(note.nextElementSibling?.getAttribute("role")).toBe("separator");
    expect(document.getElementById(menu.getAttribute("aria-describedby")!)).toBe(note);
  });

  it("can't be picked: it isn't an item, and clicking it leaves the menu open", async () => {
    const { onClose } = draw(noted(NOTE, ITEMS));
    expect(screen.getAllByRole("menuitem").map((entry) => entry.textContent)).toEqual(ITEMS.map((entry) => entry.label));
    await person().click(screen.getByText("develop is protected"));
    expect(onClose).not.toHaveBeenCalled();
    expect(pick).not.toHaveBeenCalled();
  });

  it("is passed over by the keyboard: arrows go round the items, and letters look only at them", async () => {
    const { menu } = draw(noted(NOTE, ITEMS));
    const you = person();
    menu.focus();
    await you.keyboard("{ArrowDown}");
    expect(focused()).toBe("Check out develop");
    await you.keyboard("{ArrowUp}");
    expect(focused()).toBe("Merge into main");
    // The note starts with a d, as the disabled Delete does: neither is gone to.
    await you.keyboard("d");
    expect(focused()).toBe("Merge into main");
  });

  it("leaves each item its own: picking runs it, and → opens the right submenu", async () => {
    const { menu, onClose } = draw(noted(NOTE, ITEMS));
    const you = person();
    menu.focus();
    await you.keyboard("m{ArrowRight}");
    expect(screen.getAllByRole("menu")).toHaveLength(2);
    // The note is the top menu's, not its submenu's.
    expect(screen.getAllByText("develop is protected")).toHaveLength(1);
    expect(screen.getAllByRole("menu")[1].getAttribute("aria-describedby")).toBeNull();
    expect(focused()).toBe("Merge");
    await you.keyboard("{ArrowLeft}");
    expect(focused()).toBe("Merge into main");
    await you.click(screen.getByRole("menuitem", { name: "Push develop to origin" }));
    expect(pick.mock.calls).toEqual([["push"]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("a menu without one", () => {
  it("starts with its first item, with no line above it and nothing describing it", () => {
    const { menu } = draw(ITEMS);
    expect(document.querySelector(".menu-note")).toBeNull();
    expect(menu.getAttribute("aria-describedby")).toBeNull();
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(1);
    expect(menu.textContent!.startsWith("Check out develop")).toBe(true);
  });
});

// The app draws itself again behind an open menu whenever something changes: a fetch that's
// done, checks that come in, files changed outside. Its menu is drawn again with it.
describe("a menu drawn again while it's open", () => {
  /** A menu opened by a key or a click, and a way to draw it again: `items` as they are, or others. */
  async function open(by: "key" | "click", items: () => MenuItem[], shown: unknown = "a branch's menu") {
    const you = person();
    if (by === "key") await you.keyboard("{F10}");
    else await you.click(document.body);
    const onClose = vi.fn();
    const menu = (now: MenuItem[], what: unknown) => <ContextMenu x={10} y={10} items={now} shown={what} onClose={onClose} />;
    const { rerender } = render(menu(items(), shown));
    return { you, onClose, again: (now = items(), what = shown) => rerender(menu(now, what)) };
  }
  const kept = () => ITEMS;
  /** The same items, made anew for each draw, as most of the app's button menus are. */
  const anew = () => ITEMS.map((entry) => ({ ...entry, submenu: entry.submenu?.map((inside) => ({ ...inside })) }));

  it.each([
    ["opened by a key", "key", "Check out develop"],
    ["opened by a click", "click", undefined],
  ] as const)("keeps the highlight where the arrow keys put it, %s", async (_, by, first) => {
    for (const items of [kept, anew]) {
      const { you, again } = await open(by, items);
      expect(focused()).toBe(first);
      await you.keyboard(first ? "{ArrowDown}" : "{ArrowDown}{ArrowDown}");
      expect(focused()).toBe("Push develop to origin");
      again();
      expect(focused()).toBe("Push develop to origin");
      await you.keyboard("{ArrowDown}");
      again();
      again();
      expect(focused()).toBe("Merge into main");
      cleanup();
    }
  });

  it("keeps it in a submenu too, and on the item it was opened from after ←", async () => {
    for (const items of [kept, anew]) {
      const { you, again } = await open("click", items);
      await you.keyboard("m{ArrowRight}{ArrowDown}");
      expect(focused()).toBe("Squash");
      again();
      expect(focused()).toBe("Squash");
      await you.keyboard("{ArrowLeft}");
      again();
      expect(focused()).toBe("Merge into main");
      expect(screen.getAllByRole("menu")).toHaveLength(1);
      cleanup();
    }
  });

  it("highlights nothing in one opened by a click, until a key is pressed", async () => {
    const { you, again } = await open("click", anew);
    again();
    expect(focused()).toBeUndefined();
    expect(document.activeElement).toBe(screen.getByRole("menu"));
    await you.keyboard("{ArrowDown}");
    expect(focused()).toBe("Check out develop");
  });

  it("picks the item that's highlighted, not the first one", async () => {
    const { you, again, onClose } = await open("click", anew);
    pick.mockReset();
    await you.keyboard("{ArrowDown}{ArrowDown}");
    again();
    await you.keyboard("{Enter}");
    expect(pick.mock.calls).toEqual([["push"]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["goes", () => ITEMS.filter((entry) => !entry.label.startsWith("Push"))],
    ["is turned off", () => ITEMS.map((entry) => (entry.label.startsWith("Push") ? { ...entry, disabled: true } : entry))],
  ])("still answers to its keys when the item that's highlighted %s", async (_, without) => {
    const { you, again } = await open("key", kept);
    await you.keyboard("{ArrowDown}");
    again(without());
    expect(document.activeElement).toBe(screen.getByRole("menu"));
    await you.keyboard("{ArrowDown}{ArrowDown}");
    expect(focused()).toBe("Merge into main");
  });

  it("starts at the first item of another menu shown in its place", async () => {
    const { you, again } = await open("key", kept, "File");
    await you.keyboard("{ArrowDown}");
    // The item that was highlighted is in this one too.
    again([item("New tag here…"), ...ITEMS], "View");
    expect(focused()).toBe("New tag here…");
  });

  it("starts another menu shown in its place with no submenu open", async () => {
    const { you, again } = await open("click", kept, "File");
    await you.hover(screen.getByRole("menuitem", { name: "Merge into main" }));
    await waitFor(() => expect(screen.getAllByRole("menu")).toHaveLength(2));
    // Its third item opens a submenu too.
    again([item("Zoom in"), item("Zoom out"), item("Theme", { submenu: [item("Light"), item("Dark")] })], "View");
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(screen.getByRole("menuitem", { name: "Theme" }).className).toBe("menu-item");
  });

  it("goes into a submenu the pointer opened, with →", async () => {
    const { you, again } = await open("click", kept);
    await you.hover(screen.getByRole("menuitem", { name: "Merge into main" }));
    await waitFor(() => expect(screen.getAllByRole("menu")).toHaveLength(2));
    expect(focused()).toBeUndefined();
    await you.keyboard("m{ArrowRight}");
    expect(focused()).toBe("Merge");
    await you.keyboard("{ArrowDown}");
    again();
    expect(focused()).toBe("Squash");
  });

  it("answers to its keys again when the pointer closes the submenu they were in", async () => {
    const { you } = await open("key", kept);
    await you.keyboard("m{ArrowRight}");
    expect(focused()).toBe("Merge");
    await you.hover(screen.getByRole("menuitem", { name: "Push develop to origin" }));
    await waitFor(() => expect(screen.getAllByRole("menu")).toHaveLength(1));
    await you.keyboard("{ArrowDown}");
    expect(focused()).toBe("Check out develop");
  });
});
