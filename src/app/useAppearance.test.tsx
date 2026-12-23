// @vitest-environment happy-dom
import { useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "../test/interface";
import { normalizeAppearance, type Appearance } from "../lib/appearance";
import { changeColour, changeMain } from "../lib/themes/change";
import { branchScheme } from "../lib/branchColours";
import { ThemeContext, useAppearance, type ThemeInfo } from "./useAppearance";

const window_ = vi.hoisted(() => ({ setTheme: vi.fn(async (_: string | null) => {}), setBackgroundColor: vi.fn(async (_: string) => {}), setAppIcon: vi.fn(async (_: boolean) => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => window_ }));
vi.mock("../api", () => ({ setAppIcon: window_.setAppIcon }));

/** The system's light or dark, to change. */
let system: { matches: boolean; tell: () => void };
beforeEach(() => {
  const listeners = new Set<() => void>();
  system = { matches: true, tell: () => listeners.forEach((listener) => listener()) };
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return system.matches;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  for (const fake of Object.values(window_)) fake.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("style");
});

let info: ThemeInfo;
function App({ appearance }: { appearance: Partial<Appearance> | undefined }) {
  info = useAppearance(appearance);
  return null;
}
const page = (role: string) => document.documentElement.style.getPropertyValue(role);

describe("useAppearance", () => {
  it("puts a theme's colours on the page, the canvases and the window", () => {
    render(<App appearance={{ darkTheme: "catppuccin-mocha" }} />);
    expect(page("--bg")).toBe("#1e1e2e");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect([info.theme, info.colors.background, info.colors.lanes[0]]).toEqual(["dark", "#1e1e2e", "#89b4fa"]);
    expect(info.avatars).toHaveLength(info.colors.lanes.length);
    expect(window_.setTheme).toHaveBeenLastCalledWith("dark");
    expect(window_.setBackgroundColor).toHaveBeenLastCalledWith("#1e1e2e");
    expect(window_.setAppIcon).toHaveBeenLastCalledWith(true);
  });

  it("looks as it did for someone who never chose a theme", () => {
    render(<App appearance={undefined} />);
    expect([page("--bg"), page("--accent"), info.colors.lanes[0]]).toEqual(["#14161b", "#1fb5ff", "#1fb5ff"]);
  });

  it("follows the system between the theme for light and the one for dark", () => {
    render(<App appearance={{ theme: "system", darkTheme: "catppuccin-mocha", lightTheme: "catppuccin-latte" }} />);
    expect(page("--bg")).toBe("#1e1e2e");
    expect(window_.setTheme).toHaveBeenLastCalledWith(null);
    act(() => {
      system.matches = false;
      system.tell();
    });
    expect(page("--bg")).toBe("#eff1f5");
    expect([info.theme, info.using]).toEqual(["light", "light"]);
    expect(window_.setAppIcon).toHaveBeenLastCalledWith(false);
  });

  it("tries a theme on, and leaves the window's title bar and icon be", () => {
    render(<App appearance={{ darkTheme: "catppuccin-mocha" }} />);
    for (const fake of Object.values(window_)) fake.mockClear();
    act(() => info.tryOn("catppuccin-latte"));
    expect(page("--bg")).toBe("#eff1f5");
    expect([info.theme, info.using, info.colors.background]).toEqual(["light", "dark", "#eff1f5"]);
    act(() => info.tryOn(null));
    expect(page("--bg")).toBe("#1e1e2e");
    expect(info.theme).toBe("dark");
    for (const fake of Object.values(window_)) expect(fake).not.toHaveBeenCalled();
  });

  it("tries a light theme on though the system is dark", () => {
    render(<App appearance={{ theme: "system" }} />);
    act(() => info.tryOn("tributary-light"));
    expect(page("--bg")).toBe("#ffffff");
  });

  it("colours the branches as a theme of yours says", () => {
    const mine = changeColour(normalizeAppearance({ darkTheme: "catppuccin-mocha" }), "catppuccin-mocha", "--lane-main", "#00ff00").appearance;
    render(<App appearance={mine} />);
    expect(info.branches).toEqual(branchScheme(mine, "dark"));
    expect(info.branches.main).toBe("#00ff00");
    // Its window is light when its background is.
    const light = changeMain(mine, "own-1", "background", "#ffffff").appearance;
    render(<App appearance={light} />);
    expect(window_.setTheme).toHaveBeenLastCalledWith("light");
    expect(window_.setBackgroundColor).toHaveBeenLastCalledWith("#ffffff");
  });

  it("gives what's inside it the theme", () => {
    function Inside() {
      return <p>{useContext(ThemeContext).colors.background}</p>;
    }
    function Outside() {
      return (
        <ThemeContext.Provider value={useAppearance({ theme: "light", lightTheme: "catppuccin-latte" })}>
          <Inside />
        </ThemeContext.Provider>
      );
    }
    expect(render(<Outside />).container.textContent).toBe("#eff1f5");
  });
});
