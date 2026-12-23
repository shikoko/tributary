// @vitest-environment happy-dom
import { useRef, useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { person, render, screen } from "../test/interface";
import { DEFAULT_COLUMNS } from "./CommitList";
import { ViewPanel } from "./ViewPanel";

/** The View button in a list that lets go of its commit with Esc, and the panel it opens. */
function WithButton({ onEscape, children }: { onEscape: () => void; children?: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const nothing = () => {};
  return (
    <div onKeyDown={(event) => event.key === "Escape" && onEscape()}>
      <button ref={button} onClick={() => setOpen(!open)}>
        View options
      </button>
      {children}
      {open && (
        <ViewPanel
          anchor={button}
          theme="light"
          appearance={{}}
          setAppearance={nothing}
          columns={DEFAULT_COLUMNS}
          setColumns={nothing}
          dense={false}
          setDense={nothing}
          daySeparators={false}
          setDaySeparators={nothing}
          sidebarOpen
          setSidebarOpen={nothing}
          onSettings={nothing}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

describe("ViewPanel", () => {
  it("closes with Esc, which goes no further, and gives the focus back to its button", async () => {
    const onEscape = vi.fn();
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    try {
      render(<WithButton onEscape={onEscape} />);
      const keys = person();
      const button = screen.getByRole("button", { name: "View options" });
      await keys.click(button);
      expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
      await keys.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(button);
      // Neither the list behind it nor the app's own shortcuts heard it.
      expect(onEscape).not.toHaveBeenCalled();
      expect(onWindow).not.toHaveBeenCalled();
      // With the panel closed, Esc is theirs again.
      await keys.keyboard("{Escape}");
      expect(onEscape).toHaveBeenCalledTimes(1);
      expect(onWindow).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", onWindow);
    }
  });

  it("stays open for other keys, which go on to the app", async () => {
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    try {
      render(<WithButton onEscape={() => {}} />);
      const keys = person();
      await keys.click(screen.getByRole("button", { name: "View options" }));
      await keys.keyboard("b");
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(onWindow).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", onWindow);
    }
  });

  it("closes with a click outside it, and not with one inside", async () => {
    render(
      <WithButton onEscape={() => {}}>
        <p>Elsewhere</p>
      </WithButton>,
    );
    const mouse = person();
    await mouse.click(screen.getByRole("button", { name: "View options" }));
    await mouse.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await mouse.click(screen.getByText("Elsewhere"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
