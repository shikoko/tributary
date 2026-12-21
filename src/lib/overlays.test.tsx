// @vitest-environment happy-dom
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { person, render } from "../test/interface";
import { useCloseOnEscape } from "./overlays";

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

  it("stops listening once the view closes", async () => {
    const onClose = vi.fn();
    const { unmount } = render(<View onClose={onClose} />);
    unmount();
    await person().keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });
});
