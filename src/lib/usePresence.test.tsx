// @vitest-environment happy-dom
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "../test/interface";
import { usePresence } from "./usePresence";

/** What each render that reached the screen gave back. */
let seen: { shown: boolean; closing: boolean; content: string | null }[] = [];

function Panel({ open, text }: { open: boolean; text: string }) {
  const panel = usePresence(open, open ? text : null);
  useLayoutEffect(() => {
    seen.push({ shown: panel.shown, closing: panel.closing, content: panel.content as string | null });
  });
  return panel.shown ? <div className={panel.closing ? "closing" : undefined}>{panel.content}</div> : null;
}

describe("usePresence", () => {
  beforeEach(() => {
    seen = [];
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps a closing panel on the screen from the first render after it closes, with what it last showed", () => {
    const { rerender } = render(<Panel open text="Branches" />);
    seen = [];
    rerender(<Panel open={false} text="Branches" />);
    // Never a render without it before it slides out.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((each) => each.shown && each.closing && each.content === "Branches")).toBe(true);
  });

  it("takes it away once it has had time to slide out", () => {
    const { rerender, container } = render(<Panel open text="Branches" />);
    rerender(<Panel open={false} text="Branches" />);
    expect(container.querySelector(".closing")?.textContent).toBe("Branches");
    act(() => {
      vi.advanceTimersByTime(159);
    });
    expect(container.querySelector(".closing")).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(container.textContent).toBe("");
  });

  it("stops closing when it opens again on the way out", () => {
    const { rerender, container } = render(<Panel open text="Branches" />);
    rerender(<Panel open={false} text="Branches" />);
    rerender(<Panel open text="Tags" />);
    expect(container.querySelector("div")?.className).toBe("");
    expect(container.textContent).toBe("Tags");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(container.textContent).toBe("Tags");
  });

  it("shows nothing while it starts closed", () => {
    const { container } = render(<Panel open={false} text="Branches" />);
    expect(container.textContent).toBe("");
    expect(seen[seen.length - 1]).toEqual({ shown: false, closing: false, content: null });
  });
});
