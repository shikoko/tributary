// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportPlan } from "../../app/settingsImport/plan";
import { KINDS, type Here } from "../../app/settingsImport/setting";
import { command } from "../../test/customCommands";
import { person, render, screen, waitFor, within } from "../../test/interface";
import { settingsIn, stored } from "../../test/storage";
import { ImportPage } from "./ImportPage";
import { KIND_NAMES } from "./ImportRow";

const harbour = { id: "own-1", name: "Harbour", start: "tributary-dark", main: { accent: "#2dd4bf" }, set: {}, aside: [] };
const lantern = { ...harbour, id: "own-2", name: "Paper Lantern", start: "tributary-light", main: { accent: "#ff7a45" } };
const FILE = {
  appearance: { theme: "dark", darkTheme: "own-1", ownThemes: [harbour, lantern] },
  customCommands: [command({ id: "open", name: "Open in Rider", program: "rider", args: ["{folder}"], places: ["open"], confirm: false })],
  identities: [{ id: "personal", label: "Personal", name: "Maya Chen", email: "maya@example.com", signing: "usual", signingKey: null, sshKey: null, accounts: [] }],
  "rows.compact": true,
  "columns.shown": { dateFormat: "exact" },
  "sidebar.width": 300,
  "pins:/Users/maya/notebook": ["refs/heads/main"],
};

const onImport = vi.fn<(plan: ImportPlan) => void>();
const onCancel = vi.fn();
beforeEach(() => {
  onImport.mockReset();
  onCancel.mockReset();
});

const here = (settings: Record<string, unknown> = {}): Here => ({ storage: settingsIn(settings), repositories: ["/work/notebook"], apps: [], systemDark: true });
const draw = (file: Record<string, unknown> = FILE, at = here(), exported = "2026-11-09T10:00:00.000Z") =>
  render(<ImportPage file={{ source: "tributary-settings.json", exported, settings: stored(file) }} here={at} onImport={onImport} onCancel={onCancel} />).container;

const row = (name: string) => screen.getByRole("region", { name });
const opener = (name: string) => within(row(name)).getByRole("button");
const tick = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name: `Import ${name}` });
const importing = () => screen.getByRole<HTMLButtonElement>("button", { name: "Import" });
/** The changes in a row that's open: "Compact rows Off→On". */
const lines = (name: string) => [...row(name).querySelectorAll(".import-line")].map((line) => [...line.children].map((part) => part.textContent).join(" "));

describe("the page before settings are imported", () => {
  it("says where they're from and when they were exported, and has the focus on its title", () => {
    draw();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "What do you want to import?" }));
    expect(screen.getByText(/^From tributary-settings\.json, exported on .*November.*\. Nothing changes until you press Import\.$/)).toBeTruthy();
  });

  it("doesn't say when for a file that doesn't", () => {
    draw(FILE, here(), "");
    expect(screen.getByText("From tributary-settings.json. Nothing changes until you press Import.")).toBeTruthy();
  });

  it("has a row for each kind there's something of, closed and ticked, with what's in it in a line", () => {
    draw();
    const rows = screen.getAllByRole("region").map((region) => region.querySelector(".import-row-open")!);
    expect(rows.map((one) => [one.querySelector(".import-row-text > span")!.textContent, one.querySelector("small")!.textContent, [...one.querySelectorAll(".import-chip")].map((chip) => chip.textContent).join()])).toEqual([
      ["Themes", "Harbour and Paper Lantern", "2 new"],
      ["Custom commands", "Open in Rider", "1 new"],
      ["Identities", "Personal", "1 new"],
      ["Appearance", "Theme: Harbour · Accent colour: #2dd4bf", "2 changed"],
      ["Commit list", "Compact rows: On · Dates: Exact dates and times", "2 changed"],
      ["Panels and sizes", "Panel sizes", "1 changed"],
      ["Repositories", "notebook: Pinned branches", "1 changed"],
    ]);
    expect(rows.every((one) => one.getAttribute("aria-expanded") === "false")).toBe(true);
    expect(screen.getAllByRole<HTMLInputElement>("checkbox").every((box) => box.checked)).toBe(true);
    expect(row("Themes").querySelectorAll(".import-theme").length).toBe(2);
  });

  it("opens and closes a row when it's clicked, which doesn't turn it on or off", async () => {
    draw();
    expect(lines("Commit list")).toEqual([]);
    await person().click(opener("Commit list"));
    expect(opener("Commit list").getAttribute("aria-expanded")).toBe("true");
    expect(lines("Commit list")).toEqual(["Compact rows Off→On", "Dates Relative (“3 hours ago”)→Exact dates and times"]);
    expect(tick("Commit list").checked).toBe(true);
    // Another one can be open too.
    await person().click(opener("Panels and sizes"));
    expect(lines("Commit list").length).toBe(2);
    await person().click(opener("Commit list"));
    expect(opener("Commit list").getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(lines("Commit list")).toEqual([]));
  });

  it("opens a row from the keyboard", async () => {
    draw();
    opener("Commit list").focus();
    await person().keyboard("{Enter}");
    expect(lines("Commit list").length).toBe(2);
  });

  it("turns a kind on and off with its checkbox, which doesn't open the row", async () => {
    draw();
    await person().click(tick("Commit list"));
    expect(tick("Commit list").checked).toBe(false);
    expect(row("Commit list").className).toContain("off");
    expect(opener("Commit list").getAttribute("aria-expanded")).toBe("false");
    await person().click(tick("Commit list"));
    expect(row("Commit list").className).not.toContain("off");
  });

  it("shows what a command runs, who an identity commits as and each theme's picture", async () => {
    draw();
    for (const name of ["Themes", "Custom commands", "Identities"]) await person().click(opener(name));
    expect(within(row("Custom commands")).getByText("rider {folder}").tagName).toBe("CODE");
    expect(within(row("Custom commands")).getByText(/Runs without asking/)).toBeTruthy();
    expect(within(row("Identities")).getByText(/Commits as Maya Chen <maya@example.com>/)).toBeTruthy();
    expect(within(row("Themes")).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Harbour", "Paper Lantern"]);
  });

  it("imports what's ticked, and only when it's told to", async () => {
    draw();
    await person().click(tick("Themes"));
    await person().click(tick("Custom commands"));
    expect(onImport).not.toHaveBeenCalled();
    await person().click(importing());
    const [plan] = onImport.mock.lastCall!;
    expect([...plan.writes.keys()]).toEqual(["identities", "rows.compact", "columns.shown", "sidebar.width", "pins:/work/notebook"]);
    expect([plan.added, plan.changed]).toEqual([1, 4]);
  });

  it("can't import nothing", async () => {
    draw();
    expect(importing().disabled).toBe(false);
    for (const box of screen.getAllByRole("checkbox")) await person().click(box);
    expect(importing().disabled).toBe(true);
    await person().click(tick("Identities"));
    expect(importing().disabled).toBe(false);
  });

  it("goes back with Cancel, and with the link above", async () => {
    draw();
    await person().click(screen.getByRole("button", { name: "Cancel" }));
    await person().click(screen.getByRole("button", { name: "Export and import" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onImport).not.toHaveBeenCalled();
  });

  it("says there's nothing to import when the settings are the same, with only a way back", async () => {
    draw(FILE, here({ ...FILE, "pins:/work/notebook": ["refs/heads/main"], "columns.shown": { author: true, date: true, sha: true, dateFormat: "exact", dateKind: "authored" } }));
    expect(screen.getByRole("heading", { name: "Nothing to import" })).toBeTruthy();
    expect(screen.getByText("The settings in tributary-settings.json are the same as yours.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Import" })).toBeNull();
    await person().click(screen.getByRole("button", { name: "Back" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("has a name and an icon for every kind", () => {
    expect(Object.keys(KIND_NAMES)).toEqual([...KINDS]);
    expect(new Set(Object.values(KIND_NAMES).map(({ title }) => title)).size).toBe(KINDS.length);
  });
});

describe("how the window will look, in the Appearance row", () => {
  const pictures = () => [...row("Appearance").querySelectorAll("figure")];
  /** Each picture's background and row height. */
  const drawn = () => pictures().map((figure) => [figure.querySelector("figcaption")!.textContent, figure.querySelector<HTMLElement>(".theme-scene")!.style.getPropertyValue("--accent"), figure.querySelectorAll(".theme-history-row").length > 0]);

  it("is shown now and after importing, once the row is open", async () => {
    draw();
    expect(pictures()).toEqual([]);
    await person().click(opener("Appearance"));
    expect(drawn().map(([title, accent]) => [title, accent])).toEqual([["Now", "#1fb5ff"], ["After importing", "#2dd4bf"]]);
    expect(lines("Appearance")).toEqual(["Theme Tributary Dark→Harbour", "Accent colour Azure→#2dd4bf"]);
  });

  it("follows what's ticked: the theme it would use, the rows' height, and nothing with Appearance off", async () => {
    draw();
    await person().click(opener("Appearance"));
    const after = () => drawn()[1][1];
    const markup = () => pictures()[1].innerHTML;
    const compact = markup();
    await person().click(tick("Commit list"));
    expect(markup()).not.toBe(compact);
    await person().click(tick("Themes"));
    expect(after()).toBe("#1fb5ff");
    expect(lines("Appearance")).toEqual(["Theme Harbour isn't imported, so Tributary Dark stays"]);
    await person().click(tick("Themes"));
    expect(after()).toBe("#2dd4bf");
    await person().click(tick("Appearance"));
    expect(after()).toBe("#1fb5ff");
  });

  it("isn't there when nothing in the picture changes", async () => {
    draw({ appearance: { curves: "tight" } });
    await person().click(opener("Appearance"));
    expect(pictures()).toEqual([]);
    expect(lines("Appearance")).toEqual(["Graph line bends Mixed→Tight"]);
  });
});
