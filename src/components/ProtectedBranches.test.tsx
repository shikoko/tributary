// @vitest-environment happy-dom
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RepositoryBranches } from "../lib/branchesToProtect";
import { person, render, screen, startsWithIcon, within } from "../test/interface";
import { ShieldCheckIcon, ShieldIcon } from "./Icons";
import { ProtectedBranches } from "./ProtectedBranches";

const REPO: RepositoryBranches = { names: ["main", "develop", "feature/export", "feature/tour", "updates"], current: "main", complete: true };
const saved = vi.fn();

/** The page, keeping what's protected as the settings do. */
function Page({ start, branches }: { start: string[]; branches: RepositoryBranches }) {
  const [names, setNames] = useState(start);
  return (
    <ProtectedBranches
      names={names}
      branches={branches}
      onChange={(next) => {
        saved(next);
        setNames(next);
      }}
    />
  );
}
const draw = (start: string[], more: Partial<RepositoryBranches> = {}) => render(<Page start={start} branches={{ ...REPO, ...more }} />);
const rows = () => within(screen.getByRole("list", { name: "Protected branches" })).getAllByRole("listitem");
const said = () => rows().map((row) => row.textContent);
const addButton = () => screen.getByRole("button", { name: "Add a branch" });

beforeEach(() => {
  saved.mockReset();
});

describe("the protected branches in a repository's settings", () => {
  it("say what protecting one does, and list each on a row of its own", () => {
    draw(["master", "develop", "main"]);
    expect(screen.getByText("They can't be deleted.")).toBeTruthy();
    expect(screen.getByText("You're asked to type the branch's name before a rebase, hard reset or force push.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "3 protected" })).toBeTruthy();
    expect(said()).toEqual(["mainChecked out", "develop", "masterNot in this repository"]);
  });

  it("have the shield they have in the sidebar, with a tick for the checked-out one", () => {
    const [shield, shieldTick] = [<ShieldIcon />, <ShieldCheckIcon />].map((icon) => render(icon).container.cloneNode(true) as Element);
    draw(["main", "develop", "master"]);
    const [main, develop, master] = rows();
    expect(startsWithIcon(main, shieldTick)).toBe(true);
    expect(startsWithIcon(develop, shield)).toBe(true);
    expect(startsWithIcon(master, shield)).toBe(true);
  });

  it("don't say a branch isn't there when some of the history isn't loaded", () => {
    draw(["master"], { complete: false });
    expect(said()).toEqual(["master"]);
  });

  it("take one off with its ×, and the focus goes to the next one, then to Add", async () => {
    const you = person();
    draw(["main", "develop", "updates"]);
    await you.click(screen.getByRole("button", { name: "Unprotect develop" }));
    expect(saved).toHaveBeenLastCalledWith(["main", "updates"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Unprotect updates" }));
    // The last one: the one before it.
    await you.keyboard("{Enter}");
    expect(saved).toHaveBeenLastCalledWith(["main"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Unprotect main" }));
    await you.keyboard("{Enter}");
    expect(saved).toHaveBeenLastCalledWith([]);
    expect(document.activeElement).toBe(addButton());
    // Then it says there's none.
    expect(screen.queryByRole("list", { name: "Protected branches" })).toBeNull();
    expect(screen.getByRole("heading", { name: "0 protected" })).toBeTruthy();
    expect(screen.getByText("No branch is protected.")).toBeTruthy();
  });

  it("offer the branches that aren't protected yet, and add the one picked", async () => {
    const you = person();
    draw(["main", "develop"]);
    await you.click(addButton());
    const offered = () => screen.getAllByRole("option").map((option) => option.textContent);
    expect(offered()).toEqual(["feature/export", "feature/tour", "updates"]);
    await you.keyboard("feature/t");
    // What's typed is offered too, after the branches with it in their name.
    expect(offered()).toEqual(["feature/tour", "Protect feature/t"]);
    await you.keyboard("{Enter}");
    expect(saved).toHaveBeenCalledExactlyOnceWith(["main", "develop", "feature/tour"]);
    expect(said()).toEqual(["mainChecked out", "develop", "feature/tour"]);
    expect(document.activeElement).toBe(addButton());
  });

  it("take a name typed that no branch has yet", async () => {
    const you = person();
    draw(["main"]);
    await you.click(addButton());
    await you.keyboard(" release/2.0 ");
    await you.click(screen.getByRole("option", { name: "Protect release/2.0" }));
    expect(saved).toHaveBeenCalledExactlyOnceWith(["main", "release/2.0"]);
    expect(said()).toEqual(["mainChecked out", "release/2.0Not in this repository"]);
  });

  it("don't add one twice", async () => {
    const you = person();
    draw(["main", "develop"]);
    await you.click(addButton());
    await you.keyboard("develop");
    expect(screen.queryAllByRole("option")).toEqual([]);
    expect(screen.getByText("develop is protected.")).toBeTruthy();
    await you.keyboard("{Enter}");
    expect(saved).not.toHaveBeenCalled();
  });

  it("say when every branch is protected", async () => {
    const you = person();
    draw(REPO.names);
    await you.click(addButton());
    expect(screen.getByText("Every branch is already protected.")).toBeTruthy();
  });
});
