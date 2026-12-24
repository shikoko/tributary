// @vitest-environment happy-dom
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { person, render } from "../test/interface";
import { useCloseOnEscape, useViewKeys } from "./overlays";

/** A view over the commit list that closes with Esc; given `top`, only while it's the top one. */
function View({ onClose, top = false }: { onClose: () => void; top?: boolean }) {
  const view = useRef<HTMLDivElement>(null);
  useCloseOnEscape(onClose, top ? view : undefined);
  return <div ref={view} className="diff-view" />;
}

describe("useCloseOnEscape", () => {
  it("closes the view with Esc, and with no other key", async () => {
    const onClose = vi.fn();
    render(<View onClose={onClose} />);
    const keys = person();
    await keys.keyboard("a{Enter}");
    expect(onClose).not.toHaveBeenCalled();
    await keys.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves Esc to a menu or a dialog open over it", async () => {
    const onClose = vi.fn();
    render(
      <>
        <View onClose={onClose} />
        <div role="dialog" />
      </>,
    );
    await person().keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves Esc to another view on top of it, given its own", async () => {
    const below = vi.fn();
    const above = vi.fn();
    render(
      <>
        <View onClose={below} top />
        <View onClose={above} top />
      </>,
    );
    await person().keyboard("{Escape}");
    expect(above).toHaveBeenCalledTimes(1);
    expect(below).not.toHaveBeenCalled();
  });

  it("leaves Esc to the files selected in the working tree's list, which it lets go of first", async () => {
    const onClose = vi.fn();
    const list = document.body.appendChild(document.createElement("div"));
    list.dataset.filesSelected = "";
    render(<View onClose={onClose} />);
    await person().keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    list.remove();
    await person().keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stops listening once the view closes", async () => {
    const onClose = vi.fn();
    const { unmount } = render(<View onClose={onClose} />);
    unmount();
    await person().keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });
});

/** Something in a view over the commit list that answers keys. */
function Keys({ keys }: { keys: Record<string, (() => void) | undefined> }) {
  const inside = useRef<HTMLDivElement>(null);
  useViewKeys(inside, keys);
  return (
    <div className="diff-view">
      <div ref={inside} />
      <input aria-label="Name" />
      <input type="checkbox" aria-label="Line" />
    </div>
  );
}

describe("useViewKeys", () => {
  it("answers its keys, alone or with Alt, and no others", async () => {
    const [one, e, up] = [vi.fn(), vi.fn(), vi.fn()];
    render(<Keys keys={{ 1: one, e, 2: undefined, "alt+arrowup": up }} />);
    const user = person();
    await user.keyboard("1E2{ArrowUp}{Control>}1{/Control}{Alt>}1{/Alt}");
    expect([one, e, up].map((key) => key.mock.calls.length)).toEqual([1, 1, 0]);
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(up).toHaveBeenCalledTimes(1);
  });

  it("leaves them alone while typing, but not with a box ticked", async () => {
    const one = vi.fn();
    const { getByRole } = render(<Keys keys={{ 1: one }} />);
    const user = person();
    await user.type(getByRole("textbox"), "1");
    expect(one).not.toHaveBeenCalled();
    await user.click(getByRole("checkbox"));
    await user.keyboard("1");
    expect(one).toHaveBeenCalledTimes(1);
  });

  it("leaves them to a view on top of it, or a menu", async () => {
    const one = vi.fn();
    const { rerender } = render(<Keys keys={{ 1: one }} />);
    rerender(
      <>
        <Keys keys={{ 1: one }} />
        <div className="diff-view" />
      </>,
    );
    await person().keyboard("1");
    rerender(
      <>
        <Keys keys={{ 1: one }} />
        <div role="menu" />
      </>,
    );
    await person().keyboard("1");
    expect(one).not.toHaveBeenCalled();
  });
});
