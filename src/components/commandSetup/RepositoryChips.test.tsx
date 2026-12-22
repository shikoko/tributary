// @vitest-environment happy-dom
import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { person, render, screen } from "../../test/interface";
import { RepositoryChips } from "./RepositoryChips";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
const chooseFolder = vi.mocked(open);
const NOTEBOOK = "/home/maya/notebook";
const STUDIO = "/home/maya/studio";
const KNOWN = [
  { path: NOTEBOOK, name: "notebook" },
  { path: STUDIO, name: "studio" },
];
const changed = vi.fn();

function Chips({ start }: { start: string[] }) {
  const [chosen, setChosen] = useState(start);
  return (
    <RepositoryChips
      chosen={chosen}
      here={STUDIO}
      known={KNOWN}
      onChange={(next) => {
        changed(next);
        setChosen(next);
      }}
    />
  );
}
const addButton = () => screen.getByRole("button", { name: "Add a repository" });
const offered = () => screen.queryAllByRole("option").map((option) => option.textContent);

beforeEach(() => {
  changed.mockReset();
  chooseFolder.mockReset();
});

describe("the repositories a custom command is kept to", () => {
  it("are every one until some are picked: the open one is offered first", async () => {
    const you = person();
    render(<Chips start={[]} />);
    expect(screen.getByText("Every repository")).toBeTruthy();
    expect(addButton().textContent).toBe("Add");
    await you.click(addButton());
    expect(offered()).toEqual(["studioOpen now", `notebook${NOTEBOOK}`]);
    // Nothing to go back to every repository from.
    expect(screen.queryByRole("button", { name: "Every repository" })).toBeNull();
    await you.keyboard("NOTE{Enter}");
    expect(changed).toHaveBeenCalledExactlyOnceWith([NOTEBOOK]);
    expect(document.activeElement).toBe(addButton());
  });

  it("are found by their folder too, and it says when none is", async () => {
    const you = person();
    render(<Chips start={[]} />);
    await you.click(addButton());
    await you.keyboard("maya/stu");
    expect(offered()).toEqual(["studioOpen now"]);
    await you.keyboard("x");
    expect(screen.getByText("No repository is called that")).toBeTruthy();
  });

  it("can be another folder, or every one again", async () => {
    const you = person();
    render(<Chips start={[NOTEBOOK, STUDIO]} />);
    await you.click(addButton());
    expect(screen.getByText("No other repositories")).toBeTruthy();
    chooseFolder.mockResolvedValue("/home/maya/tools");
    await you.click(screen.getByRole("button", { name: "Another folder…" }));
    await vi.waitFor(() => expect(changed).toHaveBeenLastCalledWith([NOTEBOOK, STUDIO, "/home/maya/tools"]));
    // Closing the folder window without one changes nothing.
    chooseFolder.mockResolvedValue(null);
    await you.click(addButton());
    await you.click(screen.getByRole("button", { name: "Another folder…" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(changed).toHaveBeenCalledOnce();
    await you.click(addButton());
    await you.click(screen.getByRole("button", { name: "Every repository" }));
    expect(changed).toHaveBeenLastCalledWith([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
