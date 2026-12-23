// @vitest-environment happy-dom
// Sharing a theme from the Themes window, and adding someone else's.
import { open as openFile, save } from "@tauri-apps/plugin-dialog";
import { fireEvent } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSharedThemes } from "../../app/useSharedThemes";
import { effectiveTheme, normalizeAppearance, type Appearance } from "../../lib/appearance";
import { MAX_OWN_THEMES } from "../../lib/themes/own";
import { readTheme, themeText } from "../../lib/themes/text";
import type { OwnTheme } from "../../lib/themes/types";
import { act, person, render, screen, waitFor, within } from "../../test/interface";
import { ThemesDialog } from "./ThemesDialog";

const api = vi.hoisted(() => ({ onThemesToOpen: vi.fn(async () => () => {}), readThemeFile: vi.fn(), saveThemeFile: vi.fn(), themesToOpen: vi.fn(async () => []) }));
vi.mock("../../api", async (original) => ({ ...(await original<object>()), ...api }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
const copied = vi.hoisted(() => vi.fn(async (_text: string) => {}));
vi.mock("../../lib/clipboard", () => ({ copyText: copied }));

const mocha: OwnTheme = { id: "own-1", name: "My Mocha", start: "catppuccin-mocha", main: { accent: "#94e2d5" }, set: { "--bg-panel": "#181825" }, aside: [] };
const lantern: OwnTheme = { id: "own-9", name: "Paper Lantern", start: "tributary-light", main: { background: "#fbf3e4", accent: "#a84a24" }, set: { "--lane-1": "#3f7f3a" }, aside: [] };
const LANTERN = "/themes/Paper Lantern.tributary-theme";

const noop = () => {};
const notify = vi.fn();
let now: Appearance;
let shared: ReturnType<typeof useSharedThemes>;

beforeEach(() => {
  notify.mockReset();
  copied.mockClear();
  api.saveThemeFile.mockReset().mockResolvedValue(undefined);
  api.readThemeFile.mockReset().mockResolvedValue(themeText(lantern));
  vi.mocked(save).mockReset();
  vi.mocked(openFile).mockReset();
});

function Window({ start }: { start: Partial<Appearance> }) {
  const [stored, setStored] = useState(start);
  shared = useSharedThemes(noop, notify);
  now = normalizeAppearance(stored);
  return <ThemesDialog stored={stored} theme={effectiveTheme(now.theme, true)} shared={shared} notify={notify} onChange={setStored} onClose={noop} />;
}
const open = (start: Partial<Appearance> = { darkTheme: "own-1", ownThemes: [mocha] }) => render(<Window start={start} />);

const theme = (name: string) => screen.getByRole("radio", { name });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => person().click(button(name));
const choose = async (from: string, item: string) => {
  await press(from);
  await person().click(screen.getByRole("menuitem", { name: item }));
};
const previewed = (role: string) => document.querySelector<HTMLElement>(".theme-scene")!.style.getPropertyValue(role);
const question = () => screen.queryByRole("group", { name: /Paper Lantern/ });
const pending = () => document.querySelector(".theme-item.pending");
const said = () => notify.mock.calls.map(([toast]) => toast.text);
/** Import… → From a file… */
const importFile = async () => {
  vi.mocked(openFile).mockResolvedValueOnce([LANTERN] as never);
  await choose("Import…", "From a file…");
  await waitFor(() => expect(question()).toBeTruthy());
};

describe("sharing a theme of yours", () => {
  it("copies it as text", async () => {
    open();
    await choose("Share", "Copy as text");
    expect(readTheme(copied.mock.calls[0][0])).toMatchObject({ name: "My Mocha", main: mocha.main, set: mocha.set });
    await waitFor(() => expect(said()).toEqual(["Copied My Mocha as text"]));
    // The menu closed, and the button has the focus back.
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button("Share"));
  });

  it("exports it to a file, named after it", async () => {
    vi.mocked(save).mockResolvedValueOnce("/home/sam/My Mocha.tributary-theme");
    open();
    await choose("Share", "Export to a file…");
    await waitFor(() => expect(said()).toEqual(["Exported My Mocha"]));
    expect(vi.mocked(save).mock.calls[0][0]).toMatchObject({ defaultPath: "My Mocha.tributary-theme", filters: [{ extensions: ["tributary-theme"] }] });
    expect(api.saveThemeFile).toHaveBeenCalledWith("/home/sam/My Mocha.tributary-theme", themeText(mocha));
  });

  it("adds the ending to a name typed without it", async () => {
    vi.mocked(save).mockResolvedValueOnce("/home/sam/night");
    open();
    await choose("Share", "Export to a file…");
    await waitFor(() => expect(api.saveThemeFile).toHaveBeenCalledWith("/home/sam/night.tributary-theme", themeText(mocha)));
  });

  it("does nothing when no place is chosen, and says when it can't be saved", async () => {
    vi.mocked(save).mockResolvedValueOnce(null);
    open();
    await choose("Share", "Export to a file…");
    expect(api.saveThemeFile).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    vi.mocked(save).mockResolvedValueOnce("/readonly/a.tributary-theme");
    api.saveThemeFile.mockRejectedValueOnce("Couldn't save /readonly/a.tributary-theme");
    await choose("Share", "Export to a file…");
    await waitFor(() => expect(said()).toEqual(["Couldn't save /readonly/a.tributary-theme"]));
  });

  it("is only there for themes of your own", async () => {
    open();
    await person().click(theme("Catppuccin Latte"));
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  });
});

describe("adding someone else's theme", () => {
  it("shows it from a file before it's added, changing nothing", async () => {
    open();
    await importFile();
    expect(vi.mocked(openFile).mock.calls[0][0]).toMatchObject({ multiple: true, filters: [{ extensions: ["tributary-theme", "json", "txt"] }] });
    expect(question()!.textContent).toContain("Add Paper Lantern to your themes?");
    expect(question()!.textContent).toContain("From Paper Lantern.tributary-theme");
    expect(document.activeElement).toBe(button("Add"));
    expect(previewed("--bg")).toBe("#fbf3e4");
    expect(pending()!.textContent).toBe("Paper LanternNot added yet");
    expect(screen.getByText("Started from Tributary Light, with 3 colours changed")).toBeTruthy();
    // Nothing of it can be changed yet, and yours is still in use.
    expect(screen.getAllByLabelText("Accent")[0].closest("fieldset")!.disabled).toBe(true);
    expect([button("Undo").disabled, button("Put all back").disabled]).toEqual([true, true]);
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    expect(now).toMatchObject({ theme: "dark", darkTheme: "own-1", ownThemes: [mocha] });
    expect(theme("My Mocha").getAttribute("aria-checked")).toBe("true");
  });

  it("adds it to yours and uses it, which Undo takes back", async () => {
    open();
    await importFile();
    await press("Add");
    expect(now.ownThemes).toEqual([mocha, { ...lantern, id: "own-2" }]);
    expect([now.theme, now.lightTheme, now.darkTheme]).toEqual(["light", "own-2", "own-1"]);
    expect([question(), pending()]).toEqual([null, null]);
    expect(document.activeElement).toBe(theme("Paper Lantern"));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "The theme's name" }).value).toBe("Paper Lantern");
    await press("Undo");
    expect(now).toMatchObject({ theme: "dark", ownThemes: [mocha] });
  });

  it("forgets it with Cancel, or when another theme is picked or made", async () => {
    open();
    await importFile();
    await press("Cancel");
    expect([question(), pending()]).toEqual([null, null]);
    expect(document.activeElement).toBe(theme("My Mocha"));
    expect(previewed("--bg")).toBe("#1e1e2e");
    await importFile();
    await person().click(theme("Catppuccin Latte"));
    expect(question()).toBeNull();
    expect(now.lightTheme).toBe("catppuccin-latte");
    await importFile();
    await press("New theme");
    expect(question()).toBeNull();
    expect(now.ownThemes.map((own) => own.name)).toEqual(["My Mocha", "My Latte"]);
  });

  it("says when it's one you have, and uses that", async () => {
    open({ darkTheme: "own-1", ownThemes: [mocha, { ...lantern, id: "own-2", name: "Paper Lantern (Ana)" }] });
    await importFile();
    expect(question()!.textContent).toContain("You already have this theme: Paper Lantern (Ana)");
    expect(pending()).toBeNull();
    expect(theme("Paper Lantern (Ana)").className).toContain("selected");
    expect(previewed("--bg")).toBe("#fbf3e4");
    await press("Use it");
    expect(now.ownThemes).toHaveLength(2);
    expect([now.theme, now.lightTheme]).toEqual(["light", "own-2"]);
  });

  it("gives it a name of its own beside another with the same", async () => {
    open({ darkTheme: "own-1", ownThemes: [{ ...mocha, name: "Paper Lantern" }] });
    await importFile();
    await press("Add");
    expect(now.ownThemes.map((own) => own.name)).toEqual(["Paper Lantern", "Paper Lantern 2"]);
  });

  it("adds it even with as many themes as can be made", async () => {
    open({ ownThemes: Array.from({ length: MAX_OWN_THEMES }, (_, index) => ({ ...mocha, id: `own-${index + 1}`, name: `Mocha ${index + 1}` })) });
    expect(button("New theme").disabled).toBe(true);
    await importFile();
    await press("Add");
    expect(now.ownThemes).toHaveLength(MAX_OWN_THEMES + 1);
  });

  it("goes in the light slot when following the system, and stays in view", async () => {
    open({ theme: "system", darkTheme: "own-1", ownThemes: [mocha] });
    await importFile();
    await press("Add");
    expect([now.theme, now.lightTheme, now.darkTheme]).toEqual(["system", "own-2", "own-1"]);
    expect(previewed("--bg")).toBe("#fbf3e4");
  });

  it("asks about the next one after each", async () => {
    open();
    api.readThemeFile.mockResolvedValueOnce(themeText({ ...lantern, name: "Harbour", main: {} }));
    await act(() => shared.openFiles(["/themes/Harbour.tributary-theme", LANTERN]));
    expect(screen.getByText("Add Harbour to your themes?")).toBeTruthy();
    await press("Add");
    expect(screen.getByText("Add Paper Lantern to your themes?")).toBeTruthy();
    expect(document.activeElement).toBe(button("Add"));
    await press("Add");
    expect(now.ownThemes.map((own) => own.name)).toEqual(["My Mocha", "Harbour", "Paper Lantern"]);
  });

  it("takes pasted text, as soon as there's a theme in it", async () => {
    open();
    await choose("Import…", "From text…");
    const paste = screen.getByRole("alertdialog", { name: "Import a theme" });
    const field = within(paste).getByRole("textbox", { name: "The theme's text" });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "hello" } });
    expect(paste.textContent).toContain("That isn't a theme.");
    fireEvent.change(field, { target: { value: "  " } });
    expect(paste.textContent).not.toContain("That isn't a theme.");
    fireEvent.change(field, { target: { value: themeText(lantern).replace("1,", "3,") } });
    expect(paste.textContent).toContain("newer version of Tributary");
    fireEvent.change(field, { target: { value: `Mine:\n${themeText(lantern)}` } });
    expect(screen.queryByRole("alertdialog", { name: "Import a theme" })).toBeNull();
    expect(question()!.textContent).toContain("From the text you pasted");
    expect(document.activeElement).toBe(button("Add"));
  });

  it("goes back to the themes from the paste window with Esc", async () => {
    open();
    await choose("Import…", "From text…");
    await person().keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog", { name: "Import a theme" })).toBeNull();
    expect(document.activeElement).toBe(button("Import…"));
  });

  it("does nothing when no file is chosen, and says when one isn't a theme", async () => {
    open();
    vi.mocked(openFile).mockResolvedValueOnce(null);
    await choose("Import…", "From a file…");
    expect(api.readThemeFile).not.toHaveBeenCalled();
    api.readThemeFile.mockResolvedValueOnce("{}");
    vi.mocked(openFile).mockResolvedValueOnce(["/a/package.json"] as never);
    await choose("Import…", "From a file…");
    await waitFor(() => expect(said()).toEqual(["package.json isn't a theme."]));
    expect(question()).toBeNull();
  });
});
