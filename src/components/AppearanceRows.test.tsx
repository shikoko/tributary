// @vitest-environment happy-dom
import { useState } from "react";
import { fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { person, render, screen } from "../test/interface";
import { normalizeAppearance, type Appearance } from "../lib/appearance";
import { changeColour, pickCheckColours } from "../lib/themes/change";
import { lookFor } from "../lib/themes/look";
import { appearanceRows } from "./AppearanceRows";

let now: Appearance;
const onThemes = vi.fn();

/** Settings → Appearance's rows, each under its name. */
function open(appearance: Partial<Appearance> = {}) {
  now = normalizeAppearance(appearance);
  onThemes.mockReset();
  function Rows() {
    const [stored, setStored] = useState<Partial<Appearance>>(appearance);
    const { theme } = normalizeAppearance(stored);
    const rows = appearanceRows(
      stored,
      (next) => {
        now = normalizeAppearance(next);
        setStored(next);
      },
      theme === "light" ? "light" : "dark",
      onThemes,
    );
    return [...rows.look, ...rows.graph, rows.reset].map((row) => (
      <section key={row.label} aria-label={row.label}>
        {row.kind === "custom" || row.kind === "block" ? row.content : null}
      </section>
    ));
  }
  render(<Rows />);
}

describe("Settings → Appearance", () => {
  it("chooses a theme by its tile, and opens the Themes window", async () => {
    open();
    await person().click(screen.getByRole("radio", { name: "Catppuccin Frappé" }));
    expect(now.darkTheme).toBe("catppuccin-frappe");
    await person().click(screen.getByRole("button", { name: "Preview and change colours…" }));
    expect(onThemes).toHaveBeenCalledTimes(1);
  });

  it("follows the system, and says which it is now", async () => {
    open();
    await person().click(screen.getByRole("switch", { name: "Follow the system" }));
    expect(now.theme).toBe("system");
    expect(screen.getByText("Light or dark with your system (dark now).")).toBeTruthy();
  });

  it("has the theme's accents, and changes the theme's", async () => {
    open({ darkTheme: "catppuccin-mocha" });
    const mauve = screen.getByRole("radio", { name: "Mauve" });
    expect(mauve.getAttribute("aria-checked")).toBe("true");
    await person().click(screen.getByRole("radio", { name: "Peach" }));
    expect(lookFor(now, "dark").roles["--accent"]).toBe("#fab387");
    expect(now.accent).toBe("#1fb5ff");
  });

  it("changes the graph's colours over any theme, and starts your own from the ones showing", async () => {
    open({ darkTheme: "catppuccin-mocha" });
    expect(screen.getByRole("radio", { name: "The theme's" }).getAttribute("aria-checked")).toBe("true");
    await person().click(screen.getByRole("radio", { name: "Soft" }));
    expect(now.lanes).toBe("soft");
    await person().click(screen.getByRole("radio", { name: "The theme's" }));
    await person().click(screen.getByRole("radio", { name: "Your own" }));
    expect([now.lanes, now.customLanes[0]]).toEqual(["custom", "#89b4fa"]);
  });

  it("calls Tributary's own graph colours vivid, as before", () => {
    open();
    expect(screen.getByRole("radio", { name: "Vivid" }).getAttribute("aria-checked")).toBe("true");
  });

  it("shows the checks' colours of the theme, and yours over them", async () => {
    open(pickCheckColours(normalizeAppearance({ darkTheme: "catppuccin-mocha" }), "dark", { failure: "#0000ff" }));
    const field = (name: string) => screen.getByLabelText<HTMLInputElement>(new RegExp(`^${name}`));
    expect(field("Failed").value).toBe("#0000ff");
    expect(field("Passed").value).toBe("#a6e3a1");
    fireEvent.input(field("Passed"), { target: { value: "#00ff00" } });
    expect(now.checkColors).toEqual({ failure: "#0000ff", success: "#00ff00" });
  });

  it("starts over without throwing away the themes you made", async () => {
    open({ ...changeColour(normalizeAppearance({ darkTheme: "catppuccin-mocha" }), "catppuccin-mocha", "--bg", "#000000").appearance, curves: "smooth" });
    const reset = screen.getByRole<HTMLButtonElement>("button", { name: "Reset appearance" });
    await person().click(reset);
    expect([now.darkTheme, now.curves, now.ownThemes.map((own) => own.name)]).toEqual(["tributary-dark", "mixed", ["My Mocha"]]);
    expect(reset.disabled).toBe(true);
  });
});
