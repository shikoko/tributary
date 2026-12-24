// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SHARED_ID, themeText } from "../lib/themes/text";
import type { OwnTheme } from "../lib/themes/types";
import { act, later, waitFor } from "../test/interface";
import { useSharedThemes } from "./useSharedThemes";

const api = vi.hoisted(() => ({ onThemesToOpen: vi.fn(), readThemeFile: vi.fn(), themesToOpen: vi.fn() }));
vi.mock("../api", async (original) => ({ ...(await original<object>()), ...api }));

const theme = (name: string, accent: string): OwnTheme => ({ id: SHARED_ID, name, start: "catppuccin-mocha", main: { accent }, set: {}, aside: [] });
const harbour = theme("Harbour", "#0088aa");
const lantern = theme("Paper Lantern", "#a84a24");

/** The files there are, by their path. */
const files: Record<string, string> = {};
/** Says there are more themes to open, as when one's double-clicked. */
let more: () => void;

beforeEach(() => {
  for (const path of Object.keys(files)) delete files[path];
  api.themesToOpen.mockReset().mockResolvedValue([]);
  api.onThemesToOpen.mockReset().mockImplementation(async (handler: () => void) => {
    more = handler;
    return () => {};
  });
  api.readThemeFile.mockReset().mockImplementation(async (path: string) => {
    if (!(path in files)) throw `Couldn't read ${path}`;
    return files[path];
  });
});

function shared() {
  const show = vi.fn();
  const notify = vi.fn();
  const hook = renderHook(() => useSharedThemes(show, notify));
  return { show, notify, now: () => hook.result.current, said: () => notify.mock.calls.map(([toast]) => toast.text) };
}

describe("themes other people shared", () => {
  it("shows the one Tributary was started with", async () => {
    files["C:\\Users\\sam\\Harbour.tributary-theme"] = themeText(harbour);
    api.themesToOpen.mockResolvedValueOnce(Object.keys(files));
    const { now, show, notify } = shared();
    await waitFor(() => expect(now().next).toEqual({ theme: harbour, file: "Harbour.tributary-theme" }));
    expect(show).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it("opens nothing when there's none", async () => {
    const { now, show } = shared();
    await act(async () => {});
    expect(now().next).toBeNull();
    expect(show).not.toHaveBeenCalled();
  });

  it("shows one that's double-clicked while it's running, before those waiting", async () => {
    files["/a/Harbour.tributary-theme"] = themeText(harbour);
    files["/a/Paper Lantern.tributary-theme"] = themeText(lantern);
    const { now } = shared();
    await act(() => now().openFiles(["/a/Harbour.tributary-theme"]));
    api.themesToOpen.mockResolvedValueOnce(["/a/Paper Lantern.tributary-theme"]);
    await act(async () => more());
    expect(now().next?.theme.name).toBe("Paper Lantern");
    act(() => now().done());
    expect(now().next?.theme.name).toBe("Harbour");
    act(() => now().done());
    expect(now().next).toBeNull();
  });

  it("shows several in turn, and one opened twice once", async () => {
    files["/a/one.tributary-theme"] = themeText(harbour);
    files["/a/two.tributary-theme"] = themeText(lantern);
    const { now, show } = shared();
    await act(() => now().openFiles(["/a/one.tributary-theme", "/a/two.tributary-theme"]));
    await act(() => now().openFiles(["/a/one.tributary-theme"]));
    expect(show).toHaveBeenCalledTimes(2);
    expect(now().next?.theme.name).toBe("Harbour");
    act(() => now().done());
    expect(now().next?.theme.name).toBe("Paper Lantern");
    act(() => now().done());
    expect(now().next).toBeNull();
    await act(() => now().openFiles(["/a/one.tributary-theme", "/a/two.tributary-theme"]));
    act(() => now().clear());
    expect(now().next).toBeNull();
  });

  it("says what's wrong with a file, and still shows the others", async () => {
    files["/a/notes.txt"] = "Buy lanterns";
    files["/a/new.tributary-theme"] = themeText(harbour).replace('"tributaryTheme": 1', '"tributaryTheme": 9');
    files["/a/Harbour.tributary-theme"] = themeText(harbour);
    const { now, show, said } = shared();
    await act(() => now().openFiles(["/a/notes.txt", "/a/new.tributary-theme", "/a/gone.tributary-theme"]));
    expect(said()).toEqual(["notes.txt isn't a theme.", "This theme was made with a newer version of Tributary. Update Tributary to use it.", "Couldn't read /a/gone.tributary-theme"]);
    expect(show).not.toHaveBeenCalled();
    await act(() => now().openFiles(["/a/notes.txt", "/a/Harbour.tributary-theme"]));
    expect(now().next?.theme.name).toBe("Harbour");
  });

  it("names a theme without a name after its file", async () => {
    files["/a/Night v1.2.tributary-theme"] = themeText({ ...harbour, name: "" });
    const { now } = shared();
    await act(() => now().openFiles(["/a/Night v1.2.tributary-theme"]));
    expect(now().next?.theme.name).toBe("Night v1.2");
  });

  it("reads pasted text, or says why it can't", () => {
    const { now, show } = shared();
    let wrong: unknown;
    act(() => {
      wrong = now().openText("hello");
    });
    expect([wrong, now().next]).toEqual(["notATheme", null]);
    expect(show).not.toHaveBeenCalled();
    act(() => {
      wrong = now().openText(`Try this:\n${themeText(lantern)}`);
    });
    expect([wrong, now().next]).toEqual([null, { theme: lantern, file: null }]);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("reads each file it's asked about while it's still asking", async () => {
    files["/a/Harbour.tributary-theme"] = themeText(harbour);
    const first = later<string[]>();
    api.themesToOpen.mockReturnValueOnce(first.promise);
    const { now } = shared();
    await act(async () => more());
    await act(async () => first.resolve(["/a/Harbour.tributary-theme"]));
    await waitFor(() => expect(now().next?.theme.name).toBe("Harbour"));
  });
});
