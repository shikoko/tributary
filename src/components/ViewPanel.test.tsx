// @vitest-environment happy-dom
import { useRef, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, person, render, screen } from "../test/interface";
import { normalizeAppearance, type Appearance, type Theme } from "../lib/appearance";
import { changeColour } from "../lib/themes/change";
import { lookFor } from "../lib/themes/look";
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
          onTryTheme={nothing}
          onThemes={nothing}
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

describe("the View panel's themes", () => {
  let now: Appearance;
  const onTry = vi.fn<(id: string | null) => void>();
  const onThemes = vi.fn();
  beforeEach(() => {
    onTry.mockReset();
    onThemes.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The panel, open over settings that keep what it changes. */
  function open(appearance: Partial<Appearance> = {}, theme: Theme = "dark") {
    now = normalizeAppearance(appearance);
    function Settings() {
      const anchor = useRef<HTMLButtonElement>(null);
      const [stored, setStored] = useState<Partial<Appearance>>(appearance);
      const [shown, setShown] = useState(true);
      const nothing = () => {};
      const { theme: choice } = normalizeAppearance(stored);
      return (
        <>
          <button ref={anchor}>View options</button>
          {shown && (
            <ViewPanel
              anchor={anchor}
              theme={choice === "system" ? theme : choice}
              appearance={stored}
              setAppearance={(next) => {
                now = normalizeAppearance(next);
                setStored(next);
              }}
              onTryTheme={onTry}
              onThemes={onThemes}
              columns={DEFAULT_COLUMNS}
              setColumns={nothing}
              dense={false}
              setDense={nothing}
              daySeparators={false}
              setDaySeparators={nothing}
              sidebarOpen
              setSidebarOpen={nothing}
              onSettings={nothing}
              onClose={() => setShown(false)}
            />
          )}
        </>
      );
    }
    render(<Settings />);
  }
  const tile = (name: string) => screen.getByRole("radio", { name });

  it("switch the theme with a click", async () => {
    open();
    expect(tile("Tributary Dark").getAttribute("aria-checked")).toBe("true");
    await person().click(tile("Catppuccin Latte"));
    expect([now.theme, now.lightTheme]).toEqual(["light", "catppuccin-latte"]);
    expect(tile("Catppuccin Latte").getAttribute("aria-checked")).toBe("true");
    expect(tile("Tributary Dark").getAttribute("aria-checked")).toBe("false");
  });

  it("try one on while the pointer rests on it, and not while it passes", () => {
    vi.useFakeTimers();
    open();
    const move = (element: Element) => act(() => void element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" })));
    move(tile("Catppuccin Latte"));
    act(() => void vi.advanceTimersByTime(60));
    move(tile("Catppuccin Mocha"));
    act(() => void vi.advanceTimersByTime(60));
    expect(onTry).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(100));
    expect(onTry.mock.calls).toEqual([["catppuccin-mocha"]]);
    // Moving about on it doesn't start again, and the one in use shows as it is.
    move(tile("Catppuccin Mocha"));
    act(() => void vi.advanceTimersByTime(200));
    expect(onTry).toHaveBeenCalledTimes(1);
    move(tile("Tributary Dark"));
    act(() => void vi.advanceTimersByTime(200));
    expect(onTry).toHaveBeenLastCalledWith(null);
    expect(now.darkTheme).toBe("tributary-dark");
  });

  it("stop trying one on when it's chosen, or the panel closes", async () => {
    open();
    await person().click(tile("Catppuccin Mocha"));
    expect(onTry).toHaveBeenLastCalledWith(null);
    onTry.mockReset();
    await person().keyboard("{Escape}");
    expect(onTry.mock.calls).toEqual([[null]]);
  });

  it("follow the system with one light and one dark", async () => {
    open({ darkTheme: "catppuccin-mocha" });
    await person().click(screen.getByRole("switch", { name: "Follow the system" }));
    expect(now.theme).toBe("system");
    await person().click(tile("Catppuccin Latte"));
    expect([now.theme, now.lightTheme, now.darkTheme]).toEqual(["system", "catppuccin-latte", "catppuccin-mocha"]);
    // The dark one's still the one in use here, and both are marked.
    expect(tile("Catppuccin Mocha").getAttribute("aria-checked")).toBe("true");
    expect(tile("Catppuccin Latte").title).toBe("Used when your system is light");
  });

  it("have yours among them, and the way to the Themes window", async () => {
    const mine = changeColour(normalizeAppearance({ darkTheme: "catppuccin-mocha" }), "catppuccin-mocha", "--bg", "#000000").appearance;
    open(mine);
    expect(tile("My Mocha").getAttribute("aria-checked")).toBe("true");
    await person().click(screen.getByRole("button", { name: "Preview and change colours…" }));
    expect(onThemes).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offer the accents and the graph's colours that go with the theme", async () => {
    open({ darkTheme: "catppuccin-mocha" });
    expect(screen.getByRole("button", { name: "Mauve" }).getAttribute("aria-pressed")).toBe("true");
    await person().click(screen.getByRole("button", { name: "Teal" }));
    expect(now.accents).toEqual({ "catppuccin-mocha": "#94e2d5" });
    const [first, soft] = screen.getByRole("group", { name: "Lane colours" }).querySelectorAll("button");
    expect(first.title).toBe("The theme's");
    await person().click(soft);
    expect(now.lanes).toBe("soft");
    await person().click(first);
    expect(lookFor(now, "dark").lanes[0]).toBe("#89b4fa");
  });
});
