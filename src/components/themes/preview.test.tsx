// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { person, render } from "../../test/interface";
import { DEFAULT_APPEARANCE } from "../../lib/appearance";
import { GROUPS, ROLES } from "../../lib/themes/roles";
import { lookOf } from "../../lib/themes/look";
import { colourName, GROUP_NAMES, MAIN_NAMES } from "./names";
import { coloursAt, drawnIn } from "./paint";
import { SCENES, ThemePreview, type SceneId } from "./ThemePreview";

const look = lookOf(DEFAULT_APPEARANCE, "catppuccin-mocha");
const draw = (scene: SceneId, lit: string | null = null, onPick = () => {}) => render(<ThemePreview look={look} scene={scene} lit={lit} onPick={onPick} />).container;

describe("the Themes window's preview", () => {
  it("shows every colour of a theme in one scene or the other", () => {
    const scenes = SCENES.map(({ id }) => draw(id));
    expect(ROLES.filter((role) => !scenes.some((scene) => drawnIn(scene, role).length > 0))).toEqual([]);
  });

  it("only uses colours people can change", () => {
    for (const { id } of SCENES) {
      const used = [...draw(id).querySelectorAll("[data-ink], [data-fill], [data-line]")].flatMap((part) => ["ink", "fill", "line"].flatMap((kind) => part.getAttribute(`data-${kind}`)?.split(" ") ?? []));
      expect(used.filter((role) => !ROLES.includes(role))).toEqual([]);
    }
  });

  it("is in the theme's colours, not the window's", () => {
    const scene = draw("history").querySelector<HTMLElement>(".theme-scene")!;
    expect(scene.style.getPropertyValue("--bg")).toBe("#1e1e2e");
    expect(scene.style.getPropertyValue("--accent")).toBe("#cba6f7");
    expect(scene.style.getPropertyValue("--lane-0")).toBe("#89b4fa");
  });

  it("finds the colours of what's clicked: its words', and what's behind them", async () => {
    const onPick = vi.fn();
    const scene = draw("history", null, onPick);
    await person().click([...scene.querySelectorAll("em")].find((heading) => heading.textContent === "Branches")!);
    expect(onPick).toHaveBeenLastCalledWith(["--text-muted", "--bg-panel"]);
    // A word in the code: its own colour, and its line's.
    await person().click([...scene.querySelectorAll("code span")].find((word) => word.textContent === "400")!);
    expect(onPick).toHaveBeenLastCalledWith(["--syntax-number", "--removed"]);
  });

  it("finds a border with what's inside it, and a drawing's line", () => {
    const scene = draw("parts");
    expect(coloursAt(scene.querySelector(".theme-parts-field")!)).toEqual(["--text-faint", "--accent", "--bg"]);
    const graph = draw("history").querySelectorAll("svg path");
    expect(coloursAt(graph[1])).toContain("--lane-0");
  });

  it("lights up where a colour is used, and stops", () => {
    const { container, rerender } = render(<ThemePreview look={look} scene="parts" lit="--danger-solid" onPick={() => {}} />);
    const lit = [...container.querySelectorAll("[data-lit]")];
    expect(lit.map((part) => part.textContent)).toEqual(["Delete branch"]);
    rerender(<ThemePreview look={look} scene="parts" lit={null} onPick={() => {}} />);
    expect(container.querySelector("[data-lit]")).toBeNull();
  });

  it("isn't read out: every colour in it is in the list beside it", () => {
    expect(draw("history").querySelector(".theme-preview")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("the colours' names", () => {
  it("are there for every one, each different in its group", () => {
    expect(ROLES.filter((role) => colourName(role).startsWith("--"))).toEqual([]);
    for (const group of GROUPS) expect(new Set(group.roles.map(colourName)).size).toBe(group.roles.length);
    expect(Object.values(GROUP_NAMES).every(Boolean) && Object.values(MAIN_NAMES).every(Boolean)).toBe(true);
    expect(colourName("--lane-2")).toBe("Branch 3");
  });
});
