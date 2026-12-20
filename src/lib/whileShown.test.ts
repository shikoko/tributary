import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { everyWhileShown, type Shown } from "./whileShown";

/** A window that can be hidden and shown again. */
function fakeWindow() {
  const listeners = new Set<() => void>();
  const shown = {
    hidden: false,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  const set = (hidden: boolean) => {
    shown.hidden = hidden;
    for (const listener of listeners) listener();
  };
  return { shown: shown as unknown as Shown, hide: () => set(true), show: () => set(false), listeners };
}

describe("asking for news while the window shows", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks on the timer while it shows", () => {
    const { shown } = fakeWindow();
    const run = vi.fn();
    everyWhileShown(run, 1000, shown);
    vi.advanceTimersByTime(3000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("doesn't while it's hidden, and asks once as it shows again", () => {
    const window = fakeWindow();
    const run = vi.fn();
    everyWhileShown(run, 1000, window.shown);
    window.hide();
    vi.advanceTimersByTime(5000);
    expect(run).not.toHaveBeenCalled();
    window.show();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("stops, timer and all, when asked to", () => {
    const window = fakeWindow();
    const run = vi.fn();
    const stop = everyWhileShown(run, 1000, window.shown);
    stop();
    vi.advanceTimersByTime(5000);
    window.hide();
    window.show();
    expect(run).not.toHaveBeenCalled();
    expect(window.listeners.size).toBe(0);
  });
});
