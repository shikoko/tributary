// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyImport } from "../../app/settingsImport/apply";
import { act, person, render, screen } from "../../test/interface";
import { ImportedMessage } from "./ImportedMessage";

const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
beforeEach(() => {
  reload.mockClear();
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

const imported = (added: number, changed: number) => applyImport({ writes: new Map<string, unknown>([["zoom", 1.1], ["rows.compact", true]]), added, changed }, localStorage);
const said = () => screen.queryByRole("status")?.querySelector("span")?.textContent ?? null;

describe("the message after settings were imported", () => {
  it("isn't there otherwise", () => {
    render(<ImportedMessage />);
    expect(said()).toBeNull();
  });

  it("says how much was added and changed, once", () => {
    imported(5, 9);
    const { unmount } = render(<ImportedMessage />);
    expect(said()).toBe("Settings imported: 5 added and 9 changed");
    unmount();
    // The window is opened again.
    render(<ImportedMessage />);
    expect(said()).toBeNull();
  });

  it("leaves out what there was none of", () => {
    imported(1, 0);
    render(<ImportedMessage />).unmount();
    imported(0, 1);
    render(<ImportedMessage />);
    expect(said()).toBe("Settings imported: 1 changed");
  });

  it("puts everything back with Undo, and says so once the window has reloaded", async () => {
    localStorage.setItem("tributary.zoom", "1.5");
    imported(0, 2);
    const { unmount } = render(<ImportedMessage />);
    expect(localStorage.getItem("tributary.zoom")).toBe("1.1");
    await person().click(screen.getByRole("button", { name: "Undo" }));
    expect(reload).toHaveBeenCalledOnce();
    expect([localStorage.getItem("tributary.zoom"), localStorage.getItem("tributary.rows.compact")]).toEqual(["1.5", null]);
    unmount();
    render(<ImportedMessage />);
    expect(said()).toBe("Your settings are back as they were");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("stays longer than other messages, to look around first, then goes", () => {
    vi.useFakeTimers();
    imported(0, 2);
    render(<ImportedMessage />);
    act(() => void vi.advanceTimersByTime(19_000));
    expect(said()).not.toBeNull();
    act(() => void vi.advanceTimersByTime(1_500));
    expect(said()).toBeNull();
    // What was imported stays.
    expect(localStorage.getItem("tributary.zoom")).toBe("1.1");
  });
});
