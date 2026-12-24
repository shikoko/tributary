// @vitest-environment happy-dom
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, render, screen } from "../test/interface";
import { useHistoryLeft } from "./useHistoryLeft";

let left = 0;
let measurements = 0;
let resized: () => void = () => {};

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {
        resized();
      }
      disconnect() {
        resized = () => {};
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

function Workspace() {
  const pane = useRef<HTMLDivElement>(null);
  const historyLeft = useHistoryLeft(pane, false);
  return (
    <main>
      <div data-testid="sidebar">
        <span data-testid="branch" />
      </div>
      <div
        ref={(element) => {
          pane.current = element;
          if (element) element.getBoundingClientRect = () => (measurements++, { left } as DOMRect);
        }}
      />
      <output>{historyLeft}</output>
    </main>
  );
}

const ends = (id: string) => act(() => void screen.getByTestId(id).dispatchEvent(new Event("animationend", { bubbles: true })));
const measured = () => screen.getByRole("status").textContent;

it("follows the history as it's resized, to the nearest pixel", () => {
  left = 120.4;
  render(<Workspace />);
  expect(measured()).toBe("120");
  left = 218.6;
  act(() => resized());
  expect(measured()).toBe("219");
});

it("measures again once the sidebar has finished opening, when its last step isn't observed", () => {
  left = 219;
  render(<Workspace />);
  left = 221;
  // Something in the sidebar ending an animation of its own doesn't count.
  ends("branch");
  expect(measured()).toBe("219");
  ends("sidebar");
  expect(measured()).toBe("221");
});

it("stops measuring once the view is gone", () => {
  const { unmount } = render(<Workspace />);
  const sidebar = screen.getByTestId("sidebar");
  unmount();
  measurements = 0;
  sidebar.dispatchEvent(new Event("animationend", { bubbles: true }));
  resized();
  expect(measurements).toBe(0);
});
