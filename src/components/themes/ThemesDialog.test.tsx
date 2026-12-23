// @vitest-environment happy-dom
import { fireEvent } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { person, render, screen, within } from "../../test/interface";
import type { Appearance, Theme } from "../../lib/appearance";
import { effectiveTheme, normalizeAppearance } from "../../lib/appearance";
import { copyTheme } from "../../lib/themes/change";
import { lookFor } from "../../lib/themes/look";
import { useSharedThemes } from "../../app/useSharedThemes";
import { ThemesDialog } from "./ThemesDialog";

vi.mock("../../api", async (original) => ({ ...(await original<object>()), themesToOpen: vi.fn(async () => []), onThemesToOpen: vi.fn(async () => () => {}) }));

const noop = () => {};
const notify = vi.fn();

/** The settings as they are now. */
let now: Appearance;

/** The window over settings that keep what it changes, on a system that's dark or light. */
function open(appearance: Partial<Appearance> = {}, system: Theme = "dark") {
  now = normalizeAppearance(appearance);
  const onClose = vi.fn();
  function Settings() {
    const shared = useSharedThemes(noop, notify);
    const [stored, setStored] = useState<Partial<Appearance>>(appearance);
    return (
      <ThemesDialog
        stored={stored}
        theme={effectiveTheme(normalizeAppearance(stored).theme, system === "dark")}
        shared={shared}
        notify={notify}
        onChange={(next) => {
          now = next;
          setStored(next);
        }}
        onClose={onClose}
      />
    );
  }
  render(<Settings />);
  return { onClose, window: screen.getByRole("alertdialog", { name: "Themes" }) };
}

const theme = (name: string) => screen.getByRole("radio", { name });
const swatch = (name: string) => screen.getAllByLabelText<HTMLInputElement>(name, { exact: true })[0];
const pick = (name: string, colour: string) => fireEvent.input(swatch(name), { target: { value: colour } });
const code = (name: string) => screen.getAllByLabelText<HTMLInputElement>(`${name}, as a code`)[0];
const press = (name: string) => person().click(screen.getByRole("button", { name }));
const scene = () => document.querySelector<HTMLElement>(".theme-scene")!;
const previewed = (role: string) => scene().style.getPropertyValue(role);

describe("ThemesDialog", () => {
  it("lists the themes, with the one in use picked, and uses another with a click", async () => {
    open();
    expect(screen.getAllByRole("radio").map((one) => one.getAttribute("aria-label"))).toEqual(["Tributary Light", "Catppuccin Latte", "Tributary Dark", "Catppuccin Frappé", "Catppuccin Macchiato", "Catppuccin Mocha"]);
    expect(theme("Tributary Dark").getAttribute("aria-checked")).toBe("true");
    await person().click(theme("Catppuccin Latte"));
    expect([now.theme, now.lightTheme]).toEqual(["light", "catppuccin-latte"]);
    expect(theme("Catppuccin Latte").getAttribute("aria-checked")).toBe("true");
    expect(previewed("--bg")).toBe("#eff1f5");
    // The window itself is in it too.
    expect(screen.getByRole("alertdialog").style.getPropertyValue("--bg")).toBe("#eff1f5");
  });

  it("goes through the themes with the arrow keys", async () => {
    open();
    theme("Tributary Dark").focus();
    await person().keyboard("{ArrowDown}");
    expect(now.darkTheme).toBe("catppuccin-frappe");
    await person().keyboard("{ArrowUp}{ArrowUp}");
    expect([now.theme, now.lightTheme]).toEqual(["light", "catppuccin-latte"]);
  });

  it("previews the theme pointed at, without using it", async () => {
    open();
    const mouse = person();
    await mouse.hover(theme("Catppuccin Mocha"));
    expect(previewed("--bg")).toBe("#1e1e2e");
    expect(now.darkTheme).toBe("tributary-dark");
    await mouse.unhover(theme("Catppuccin Mocha"));
    expect(previewed("--bg")).toBe("#14161b");
  });

  it("makes your own copy when a colour changes, and the rest follow a main one", async () => {
    open({ darkTheme: "catppuccin-mocha" });
    expect(screen.getByText("Change any colour to make your own copy.")).toBeTruthy();
    pick("Removed and failed", "#ff0000");
    expect(now.ownThemes.map((own) => own.name)).toEqual(["My Mocha"]);
    expect(theme("My Mocha").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Started from Catppuccin Mocha")).toBeTruthy();
    expect(previewed("--check-failure")).toBe("#ff0000");
    expect(lookFor(now, "dark").roles["--danger"]).toBe("#ff0000");
    expect(code("Removed and failed").value).toBe("#ff0000");
    // Only the one: changing it further is the same theme.
    pick("Text", "#ffffff");
    expect(now.ownThemes).toHaveLength(1);
  });

  it("changes any single colour, from its group, and puts it back", async () => {
    open({ darkTheme: "catppuccin-mocha" });
    await press("Graph");
    pick("Main branch", "#00ff00");
    expect(previewed("--lane-main")).toBe("#00ff00");
    expect(screen.getByRole("button", { name: /^Graph/ }).textContent).toContain("1 changed");
    await press("Put Main branch back");
    expect(now.ownThemes[0].set).toEqual({});
    expect(screen.getByRole("button", { name: /^Graph/ }).textContent).not.toContain("changed");
  });

  it("takes a colour typed as a code", async () => {
    open();
    const field = code("Accent");
    await person().clear(field);
    await person().type(field, "ff8800");
    expect(lookFor(now, "dark").roles["--accent"]).toBe("#ff8800");
    await person().clear(code("Accent"));
    await person().type(code("Accent"), "teal{Enter}");
    expect(code("Accent").value).toBe("#ff8800");
  });

  it("finds a colour by its name or its group's", async () => {
    open();
    const find = screen.getByRole("textbox", { name: "Find a colour" });
    await person().type(find, "keyw");
    expect(swatch("Keywords")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Graph" })).toBeNull();
    await person().clear(find);
    await person().type(find, "team");
    expect(swatch("Other people")).toBeTruthy();
    await person().type(find, "xyz");
    expect(screen.getByText("No colour has that name.")).toBeTruthy();
  });

  it("lists the colours of a part of the preview that's clicked", async () => {
    open();
    await person().click([...scene().querySelectorAll("em")].find((heading) => heading.textContent === "Branches")!);
    const found = screen.getByRole("region", { name: "What you clicked" });
    expect(within(found).getAllByLabelText(/, as a code$/).map((field) => field.getAttribute("aria-label"))).toEqual(["Quiet text, as a code", "Side panels, as a code"]);
    await person().click(within(found).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "What you clicked" })).toBeNull();
  });

  it("lights up a colour that's pointed at, and turns to the scene it's in when it's opened", async () => {
    open();
    await press("Checks");
    const row = swatch("Text on failed").closest(".colour-row")!;
    await person().hover(row);
    // Not in this scene, which stays while it's only pointed at.
    expect(scene().querySelector(".theme-scene-history")).toBeTruthy();
    fireEvent.pointerDown(swatch("Text on failed"));
    expect(scene().querySelector(".theme-parts")).toBeTruthy();
    expect(scene().querySelector("[data-lit]")?.textContent).toBe("1 failed");
  });

  it("follows the system, with a theme for when it's light and one for when it's dark", async () => {
    open({ darkTheme: "catppuccin-mocha" });
    await person().click(screen.getByRole("switch", { name: "Follow the system" }));
    expect(now.theme).toBe("system");
    expect(screen.getByText("When your system is light")).toBeTruthy();
    await person().click(theme("Catppuccin Latte"));
    expect([now.theme, now.lightTheme, now.darkTheme]).toEqual(["system", "catppuccin-latte", "catppuccin-mocha"]);
    expect(theme("Catppuccin Latte").title).toBe("Used when your system is light");
    expect(theme("Catppuccin Mocha").title).toBe("Used when your system is dark");
    // It shows the one being looked at, though the system is dark.
    expect(previewed("--bg")).toBe("#eff1f5");
    // Off again: the one that shows now, which is the dark one.
    await person().click(screen.getByRole("switch", { name: "Follow the system" }));
    expect(now.theme).toBe("dark");
    expect(theme("Catppuccin Mocha").getAttribute("aria-checked")).toBe("true");
  });

  it("starts a new theme from the one being looked at, renames it and deletes it", async () => {
    open({ darkTheme: "catppuccin-frappe" });
    await press("New theme");
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: "The theme's name" });
    expect(name.value).toBe("My Frappé");
    await person().clear(name);
    await person().type(name, "Evening");
    expect(theme("Evening").getAttribute("aria-checked")).toBe("true");
    await press("Delete");
    expect(now.ownThemes).toEqual([]);
    expect(theme("Catppuccin Frappé").getAttribute("aria-checked")).toBe("true");
    // Deleted by mistake: Undo brings it back.
    await press("Undo");
    expect(theme("Evening").getAttribute("aria-checked")).toBe("true");
  });

  it("points out text that's hard to read, and fixes it", async () => {
    open();
    await press("Text");
    pick("Quiet text", "#2a2a2a");
    expect(screen.getByRole("status").textContent).toContain("1 colour is hard to read");
    await press("Fix Quiet text");
    expect(screen.queryByRole("status")).toBeNull();
    pick("Quiet text", "#2a2a2a");
    pick("Second text", "#2a2a2a");
    expect(screen.getByRole("status").textContent).toContain("2 colours are hard to read");
    await press("Fix all");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps its own words in the colours the theme started with", async () => {
    const { window } = open({ darkTheme: "catppuccin-mocha" });
    pick("Text", "#1e1e2e");
    expect(previewed("--text")).toBe("#1e1e2e");
    expect(window.style.getPropertyValue("--text")).toBe("#cdd6f4");
  });

  it("puts everything back", async () => {
    open();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Put all back" }).disabled).toBe(true);
    pick("Accent", "#ff0000");
    pick("Background", "#000000");
    await press("Put all back");
    expect([now.ownThemes[0].main, now.ownThemes[0].set]).toEqual([{}, {}]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Put all back" }).disabled).toBe(true);
  });

  it("can't make more of your own than there can be", () => {
    let appearance = normalizeAppearance({});
    for (let count = 0; count < 50; count++) appearance = copyTheme(appearance, "tributary-dark").appearance;
    open({ ...appearance, darkTheme: "tributary-dark" });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "New theme" }).disabled).toBe(true);
    expect(screen.getByText(/^You have 50 themes of your own/)).toBeTruthy();
    expect(swatch("Accent").matches(":disabled") || Boolean(swatch("Accent").closest("fieldset:disabled, fieldset[disabled]"))).toBe(true);
  });

  it("closes with Esc and with its button", async () => {
    const { onClose } = open();
    await person().keyboard("{Escape}");
    await person().click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("ThemesDialog's Undo", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("takes back a step at a time, and a colour dragged through its picker as one", async () => {
    open();
    const undo = () => screen.getByRole<HTMLButtonElement>("button", { name: "Undo" });
    expect(undo().disabled).toBe(true);
    for (const colour of ["#ff0000", "#ee0000", "#dd0000"]) {
      pick("Accent", colour);
      vi.advanceTimersByTime(50);
    }
    vi.advanceTimersByTime(3000);
    pick("Accent", "#00ff00");
    expect(lookFor(now, "dark").roles["--accent"]).toBe("#00ff00");
    fireEvent.click(undo());
    expect(lookFor(now, "dark").roles["--accent"]).toBe("#dd0000");
    fireEvent.click(undo());
    expect(now.ownThemes).toEqual([]);
    expect(theme("Tributary Dark").getAttribute("aria-checked")).toBe("true");
    expect(undo().disabled).toBe(true);
  });

  it("takes back a theme that was chosen", () => {
    open();
    fireEvent.click(theme("Catppuccin Mocha"));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(now.darkTheme).toBe("tributary-dark");
    expect(theme("Tributary Dark").getAttribute("aria-checked")).toBe("true");
  });
});
