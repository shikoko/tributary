// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { person, render, screen } from "../test/interface";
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
const focused = () => document.activeElement?.querySelector(".menu-label")?.textContent;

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
