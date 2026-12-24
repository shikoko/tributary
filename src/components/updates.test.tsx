// @vitest-environment happy-dom
// A new version, from the check to the window that installs it: downloaded and installed by
// itself in an installed copy, and only pointed to in the portable version for Windows.
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUpdateNotice } from "../app/useUpdateNotice";
import { useUpdates, type UpdateInfo, type Updates } from "../lib/updates";
import { person, render, screen, waitFor, within } from "../test/interface";
import { AboutDialog } from "./AboutDialog";
import type { ToastMessage } from "./Toast";
import { UpdateDialog } from "./UpdateDialog";
import { UpdatePill } from "./UpdatePill";

const invoke = vi.hoisted(() => vi.fn());
const openInBrowser = vi.hoisted(() => vi.fn());
vi.mock("../api/invoke", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("../lib/weblinks", async (original) => ({ ...(await original<typeof import("../lib/weblinks")>()), openInBrowser }));

const ZIP = "https://github.com/shikoko/tributary/releases/download/v0.28.0/Tributary_0.28.0_x64-portable.zip";
const installed: UpdateInfo = { version: "0.28.0", current: "0.27.0", notes: "## New\n- Something", date: null, ready: false, portable: null };
const portable: UpdateInfo = { ...installed, portable: ZIP };

/** What the backend answers a check with: a version, or none. */
let found: UpdateInfo | null;
const calls = (command: string) => invoke.mock.calls.filter(([name]) => name === command).length;
beforeEach(() => {
  found = null;
  openInBrowser.mockReset();
  invoke.mockReset();
  invoke.mockImplementation(async (command: string) => {
    if (command === "updated_by") return "itself";
    if (command === "check_for_update") return found;
    return undefined;
  });
});

let updates: Updates;
const toasts: ToastMessage[] = [];
/** The parts of the window that say there's a new version, as App puts them together. */
function Window({ about = false }: { about?: boolean }) {
  updates = useUpdates(false);
  const [open, setOpen] = useState(false);
  const [notify] = useState(() => (toast: ToastMessage) => void toasts.push(toast));
  const [show] = useState(() => () => setOpen(true));
  useUpdateNotice(updates, notify, show);
  return (
    <>
      <UpdatePill updates={updates} onShow={show} />
      {about && (
        <AboutDialog version="0.27.0" updates={updates} auto setAuto={() => {}} beta={false} setBeta={() => {}} onInstall={show} onWhatsNew={() => {}} onLicences={() => {}} onClose={() => {}} />
      )}
      {open && <UpdateDialog updates={updates} onClose={() => setOpen(false)} />}
    </>
  );
}
/** Draws it, and looks for a new version. */
async function check(newer: UpdateInfo | null, about = false) {
  toasts.length = 0;
  found = newer;
  render(<Window about={about} />);
  await updates.check();
  await waitFor(() => expect(updates.checkedAt).not.toBeNull());
}

describe("a new version, in the portable version", () => {
  it("isn't downloaded here, as it couldn't be installed", async () => {
    await check(portable);
    expect(updates.available).toEqual(portable);
    expect(calls("download_update")).toBe(0);
    expect(updates).toMatchObject({ ready: false, downloading: null, error: null });
  });

  it("is said to be out once, with Update, which opens its window", async () => {
    await check(portable);
    expect(toasts.map(({ text, action }) => [text, action?.label])).toEqual([["Tributary 0.28.0 is out", "Update"]]);
    await updates.check();
    expect(toasts).toHaveLength(1);
    toasts[0].action!.onClick();
    expect(await screen.findByRole("alertdialog", { name: "Tributary 0.28.0 is available" })).toBeTruthy();
  });

  it("has the Update button in the tab bar, and a window that says how to change to it and downloads its .zip", async () => {
    const user = person();
    await check(portable);
    await user.click(screen.getByRole("button", { name: "Update" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("You have version 0.27.0. The portable version doesn't update itself.");
    // Emptying the folder first would take the settings with it.
    expect(dialog.textContent).toContain("Don't empty the folder first: your settings are in it.");
    expect(dialog.textContent).toContain("Something");
    expect(screen.queryByRole("button", { name: /Restart|Downloading/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Download" }));
    expect(openInBrowser.mock.calls).toEqual([[ZIP]]);
    // Still there, for what to do once it's downloaded.
    expect(screen.queryByRole("alertdialog")).not.toBeNull();
    expect(calls("restart_to_update") + calls("download_update")).toBe(0);
    await user.click(screen.getByRole("button", { name: "Later" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("is in About Tributary, which keeps its switches", async () => {
    const user = person();
    await check(portable, true);
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Tributary 0.28.0 is available");
    expect(status.textContent).toContain("This copy doesn't update itself · What's new");
    expect(screen.getAllByRole("switch")).toHaveLength(2);
    // Beside the tab bar's own.
    await user.click(within(status).getByRole("button", { name: "Update" }));
    expect(await screen.findByRole("alertdialog", { name: "Tributary 0.28.0 is available" })).toBeTruthy();
  });

  it("is up to date when there's nothing newer", async () => {
    await check(null, true);
    expect((await screen.findByRole("status")).textContent).toContain("You're up to date");
    expect(screen.queryByRole("button", { name: "Update" })).toBeNull();
    expect(toasts).toEqual([]);
  });
});

describe("a new version, in an installed copy", () => {
  it("is downloaded as soon as it's found, then installed by restarting", async () => {
    const user = person();
    await check(installed);
    await waitFor(() => expect(updates.ready).toBe(true));
    expect(calls("download_update")).toBe(1);
    expect(toasts.map(({ text, action }) => [text, action?.label])).toEqual([["Tributary 0.28.0 is ready: it installs when you restart or quit", "Restart"]]);
    await user.click(screen.getByRole("button", { name: "Restart to update" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("Restarting installs it");
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Restart now" }));
    expect(calls("restart_to_update")).toBe(1);
    expect(openInBrowser).not.toHaveBeenCalled();
  });

  it("says it's out, and tries again, when it couldn't be downloaded", async () => {
    const user = person();
    invoke.mockImplementation(async (command: string) => {
      if (command === "updated_by") return "itself";
      if (command === "check_for_update") return installed;
      if (command === "download_update") throw new Error("No connection");
    });
    await check(installed);
    await waitFor(() => expect(updates.error).toEqual({ step: "download", message: "No connection" }));
    expect(toasts.map(({ text }) => text)).toEqual(["Tributary 0.28.0 is out"]);
    await user.click(screen.getByRole("button", { name: "Update" }));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(calls("download_update")).toBe(2);
  });

  it("isn't downloaded again when it's ready already", async () => {
    await check({ ...installed, ready: true });
    expect(calls("download_update")).toBe(0);
    expect(updates.ready).toBe(true);
  });
});
