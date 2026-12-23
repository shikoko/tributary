// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "../test/interface";
import { useDrop } from "./useWindowEvents";

type Dragged = { payload: { type: "enter" | "drop"; paths: string[] } | { type: "over" | "leave" } };
let drag: (event: Dragged) => void;
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (handler: typeof drag) => {
      drag = handler;
      return () => {};
    },
  }),
}));

const onDrop = vi.fn();
beforeEach(() => {
  onDrop.mockReset();
});

describe("dragging files over the window", () => {
  const over = () => {
    const hook = renderHook(() => useDrop(onDrop));
    const send = (payload: Dragged["payload"]) => {
      act(() => drag({ payload }));
      return hook.result.current;
    };
    return { send, now: () => hook.result.current };
  };

  it("tells a theme from a folder, until it's dropped or taken away", () => {
    const { send, now } = over();
    expect(now()).toBeNull();
    expect(send({ type: "enter", paths: ["/a/Harbour.tributary-theme"] })).toBe("theme");
    expect(send({ type: "over" })).toBe("theme");
    expect(send({ type: "leave" })).toBeNull();
    expect(send({ type: "enter", paths: ["/a/notebook"] })).toBe("folder");
    expect(send({ type: "over" })).toBe("folder");
    expect(send({ type: "drop", paths: ["/a/notebook"] })).toBeNull();
    expect(onDrop.mock.calls).toEqual([["/a/notebook"]]);
  });

  it("opens nothing for a drop without files (a piece of text)", () => {
    const { send } = over();
    expect(send({ type: "over" })).toBe("folder");
    expect(send({ type: "drop", paths: [] })).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });
});
