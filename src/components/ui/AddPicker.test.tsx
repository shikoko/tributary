// @vitest-environment happy-dom
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { person, render, screen } from "../../test/interface";
import { AddPicker } from "./AddPicker";

const NAMES = ["apple", "banana", "cherry"];
const onPick = vi.fn();
const onEscape = vi.fn();

/** Fruit to add, in a page that Esc would close. */
function draw(more: Partial<Parameters<typeof AddPicker>[0]> = {}) {
  onPick.mockReset();
  onEscape.mockReset();
  render(
    <div onKeyDown={(event) => event.key === "Escape" && onEscape()}>
      <AddPicker
        name="Add a fruit"
        find="Find a fruit"
        listName="Fruit"
        options={(words) => NAMES.filter((name) => name.includes(words)).map((name) => ({ key: name, label: name }))}
        none={(words) => (words ? `No ${words}` : "No fruit")}
        onPick={onPick}
        {...more}
      />
      <button>Elsewhere</button>
    </div>,
  );
  return screen.getByRole("button", { name: "Add a fruit" });
}
const offered = () => screen.getAllByRole("option").map((option) => option.textContent);
const active = () => screen.getAllByRole("option").find((option) => option.getAttribute("aria-selected") === "true")?.textContent;

describe("an Add button with a list to pick from", () => {
  it("opens the list with its box ready to type in, and closes it on a second click", async () => {
    const you = person();
    const add = draw();
    expect(add.getAttribute("aria-expanded")).toBe("false");
    await you.click(add);
    expect(add.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Find a fruit" }));
    expect(offered()).toEqual(NAMES);
    await you.click(add);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("finds by typing, and picks with Enter, putting the focus back on the button", async () => {
    const you = person();
    const add = draw();
    await you.click(add);
    await you.keyboard("an");
    expect(offered()).toEqual(["banana"]);
    await you.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledExactlyOnceWith("banana");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(add);
  });

  it("goes through the list with the arrows, round its ends, and starts again when typing", async () => {
    const you = person();
    draw();
    await you.click(screen.getByRole("button", { name: "Add a fruit" }));
    const box = screen.getByRole("combobox");
    expect(active()).toBe("apple");
    await you.keyboard("{ArrowDown}");
    expect(active()).toBe("banana");
    expect(document.getElementById(box.getAttribute("aria-activedescendant")!)?.textContent).toBe("banana");
    await you.keyboard("{ArrowUp}{ArrowUp}");
    expect(active()).toBe("cherry");
    await you.keyboard("{ArrowDown}");
    expect(active()).toBe("apple");
    await you.keyboard("{ArrowDown}e");
    expect(active()).toBe("apple");
  });

  it("picks what's clicked, and lights up what the pointer is on", async () => {
    const you = person();
    draw();
    await you.click(screen.getByRole("button", { name: "Add a fruit" }));
    await you.hover(screen.getByRole("option", { name: "cherry" }));
    expect(active()).toBe("cherry");
    await you.click(screen.getByRole("option", { name: "cherry" }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith("cherry");
  });

  it("says when there's nothing, and Enter does nothing then", async () => {
    const you = person();
    draw();
    await you.click(screen.getByRole("button", { name: "Add a fruit" }));
    await you.keyboard("fig");
    expect(screen.getByText("No fig")).toBeTruthy();
    await you.keyboard("{ArrowDown}{Enter}");
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Add a fruit" })).toBeTruthy();
  });

  it("closes on Esc alone, not what it's in", async () => {
    const you = person();
    const add = draw();
    await you.click(add);
    await you.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(add);
    await you.keyboard("{Escape}");
    expect(onEscape).toHaveBeenCalledOnce();
  });

  it("closes when the focus goes elsewhere, and leaves it there", async () => {
    const you = person();
    await you.click(draw());
    await you.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Elsewhere" }));
  });

  it("has more to choose under the list, which can close it", async () => {
    const you = person();
    const add = draw({
      children: "Add",
      footer: (close) => (
        <button onMouseDown={(event) => event.preventDefault()} onClick={close}>
          Never mind
        </button>
      ),
    });
    expect(add.textContent).toBe("Add");
    await you.click(add);
    await you.click(screen.getByRole("button", { name: "Never mind" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(add);
  });

  it("tells what's typed, for options that take finding out", async () => {
    const you = person();
    const onFind = vi.fn();
    await you.click(draw({ onFind }));
    expect(onFind).not.toHaveBeenCalled();
    await you.keyboard("an ");
    expect(onFind.mock.calls).toEqual([["a"], ["an"], ["an"]]);
  });

  it("gives its button to what it's in", () => {
    let given: HTMLButtonElement | null = null;
    function Holder() {
      const button = useRef<HTMLButtonElement>(null);
      return (
        <div ref={() => void (given = button.current)}>
          <AddPicker name="Add" find="Find" listName="List" options={() => []} none={() => ""} onPick={() => {}} button={button} />
        </div>
      );
    }
    render(<Holder />);
    expect(given).toBe(screen.getByRole("button", { name: "Add" }));
  });
});
