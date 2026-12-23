// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsDialog } from "../components/SettingsDialog";
import { settingsTransferRows, shownAddress } from "../components/SettingsTransferRow";
import type { ToastMessage } from "../components/Toast";
import { person, render, screen, within } from "../test/interface";
import { useSettingsImport } from "./useSettingsImport";

const fake = vi.hoisted(() => ({ open: vi.fn(), readSettingsFile: vi.fn(), importSettingsFromRepository: vi.fn(), applyImport: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: fake.open, save: vi.fn() }));
vi.mock("../api", async (original) => ({ ...(await original<object>()), readSettingsFile: fake.readSettingsFile, importSettingsFromRepository: fake.importSettingsFromRepository, installedApps: () => Promise.resolve([]) }));
const { applyImport } = await vi.importActual<typeof import("./settingsImport/apply")>("./settingsImport/apply");
vi.mock("./settingsImport/apply", async (original) => ({ ...(await original<object>()), applyImport: fake.applyImport }));

const notify = vi.fn<(toast: ToastMessage) => void>();
const close = vi.fn();
const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});

const file = (settings: Record<string, unknown>, more: object = {}) => JSON.stringify({ app: "Tributary", version: 1, exported: "2026-11-09T10:00:00.000Z", settings: Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, JSON.stringify(value)])), ...more });

beforeEach(() => {
  localStorage.clear();
  for (const mock of [...Object.values(fake), notify, close, reload]) mock.mockReset();
  fake.applyImport.mockImplementation(applyImport);
  fake.open.mockResolvedValue("C:\\Users\\maya\\tributary-settings.json");
  fake.readSettingsFile.mockResolvedValue(file({ zoom: 1.1, "rows.compact": true }));
});

/** Settings, with only Export and import in it. */
function Settings() {
  const importing = useSettingsImport(notify);
  const rows = settingsTransferRows((text) => notify({ text }), importing.read);
  return <SettingsDialog sections={[{ id: "Export and import", title: "Export and import", rows, page: importing.page }]} onClose={close} />;
}
const press = (name: string) => person().click(screen.getByRole("button", { name }));
const page = () => screen.queryByRole("heading", { name: "What do you want to import?" });

describe("importing settings from Settings", () => {
  it("shows what a file changes before anything does, and imports it from there", async () => {
    render(<Settings />);
    await press("Import from a file…");
    expect(page()).not.toBeNull();
    expect(screen.getByText(/^From tributary-settings\.json, exported on/)).toBeTruthy();
    expect(localStorage.getItem("tributary.zoom")).toBeNull();
    // Its buttons are the window's.
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
    await press("Import");
    expect([localStorage.getItem("tributary.zoom"), localStorage.getItem("tributary.rows.compact")]).toEqual(["1.1", "true"]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("goes back to the settings with Cancel or Esc, with nothing changed", async () => {
    render(<Settings />);
    await press("Import from a file…");
    await press("Cancel");
    expect(page()).toBeNull();
    await press("Import from a file…");
    await person().keyboard("{Escape}");
    expect(page()).toBeNull();
    expect(screen.getByRole("button", { name: "Import from a file…" })).toBeTruthy();
    expect(close).not.toHaveBeenCalled();
    expect(localStorage.getItem("tributary.zoom")).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("does nothing when no file is chosen", async () => {
    fake.open.mockResolvedValue(null);
    render(<Settings />);
    await press("Import from a file…");
    expect(page()).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it("says when a file isn't Tributary's, or can't be read, and stays where it was", async () => {
    render(<Settings />);
    fake.readSettingsFile.mockResolvedValue("{}");
    await press("Import from a file…");
    expect(notify).toHaveBeenLastCalledWith({ text: "That isn't a file of Tributary's settings." });
    fake.readSettingsFile.mockRejectedValue("The file is too big");
    await press("Import from a file…");
    expect(notify).toHaveBeenLastCalledWith({ text: "The file is too big" });
    expect(page()).toBeNull();
  });

  it("shows what a repository's settings change too, with the repository's address", async () => {
    fake.importSettingsFromRepository.mockResolvedValue(file({ zoom: 1.1 }));
    render(<Settings />);
    await press("Import from a repository…");
    const dialog = within(screen.getByRole("alertdialog", { name: "Import settings from a repository" }));
    await person().type(dialog.getByRole("textbox"), "https://maya:secret@git.example.com/maya/settings.git");
    await person().click(dialog.getByRole("button", { name: "Next" }));
    expect(fake.importSettingsFromRepository).toHaveBeenCalledWith("https://maya:secret@git.example.com/maya/settings.git");
    expect(page()).not.toBeNull();
    expect(screen.getByText(/^From git\.example\.com\/maya\/settings, exported on/)).toBeTruthy();
    expect(screen.queryByRole("alertdialog", { name: "Import settings from a repository" })).toBeNull();
    expect(localStorage.getItem("tributary.zoom")).toBeNull();
  });

  it("stays in the repository's window when it can't be read, with why", async () => {
    fake.importSettingsFromRepository.mockRejectedValue("There are no settings in that repository");
    render(<Settings />);
    await press("Import from a repository…");
    const dialog = within(screen.getByRole("alertdialog", { name: "Import settings from a repository" }));
    await person().type(dialog.getByRole("textbox"), "https://git.example.com/maya/settings.git");
    await person().click(dialog.getByRole("button", { name: "Next" }));
    expect(dialog.getByText("There are no settings in that repository")).toBeTruthy();
    expect(page()).toBeNull();
  });

  it("says why when the settings can't be stored, and leaves the page open", async () => {
    render(<Settings />);
    await press("Import from a file…");
    fake.applyImport.mockImplementationOnce(() => {
      throw new Error("The quota has been exceeded.");
    });
    await press("Import");
    expect(notify.mock.lastCall![0].text).toBe("Couldn't import the settings: The quota has been exceeded.");
    expect(page()).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("a repository's address, as it's shown", () => {
  it("leaves out how it's reached, and who by", () => {
    expect(shownAddress("https://github.com/maya/settings.git")).toBe("github.com/maya/settings");
    expect(shownAddress("https://maya:secret@git.example.com/maya/settings.git/")).toBe("git.example.com/maya/settings");
    expect(shownAddress("ssh://git@git.example.com:2222/maya/settings")).toBe("git.example.com:2222/maya/settings");
    expect(shownAddress("git@github.com:maya/settings.git")).toBe("github.com:maya/settings");
    expect(shownAddress("/srv/git/settings.git")).toBe("/srv/git/settings");
  });
});
