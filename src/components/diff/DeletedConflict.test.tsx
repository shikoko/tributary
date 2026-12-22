// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { conflictCommits, fileDiff, type Action, type ConflictedFile, type FileDiff } from "../../api";
import { conflict } from "../../test/conflicts";
import { later, person, render, screen, waitFor, within } from "../../test/interface";
import { DeletedConflict } from "./DeletedConflict";

vi.mock("../../api", async (original) => ({ ...(await original<typeof import("../../api")>()), fileDiff: vi.fn(), conflictCommits: vi.fn() }));
const diff = vi.mocked(fileDiff);
const commits = vi.mocked(conflictCommits);

const changes = (more: Partial<FileDiff> = {}): FileDiff => ({
  path: "docs/storage.md",
  binary: false,
  lfs: false,
  tooLarge: false,
  additions: 1,
  deletions: 0,
  hunks: [{ section: "", lines: [{ kind: "added", old: null, new: 7, text: "Version 3 added drafts." }] }],
  sizeBefore: null,
  sizeAfter: null,
  media: null,
  submodule: null,
  ...more,
});

beforeEach(() => {
  diff.mockReset().mockResolvedValue(changes());
  commits.mockReset().mockResolvedValue({
    mine: { id: "a1", summary: "Save drafts as you type", author: "Maya Chen", time: Date.now() / 1000 - 7200 },
    theirs: { id: "b2", summary: "Move the storage notes to the wiki", author: "Priya Nair", time: Date.now() / 1000 - 3600 },
    conflicts: [],
  });
});

function show(kind: ConflictedFile["kind"], run: (action: Action) => void | Promise<unknown> = () => {}) {
  const ran: Action[] = [];
  render(
    <section className="diff-view">
      <DeletedConflict repoPath="/work/notebook" conflict={conflict("docs/storage.md", { kind })} mine="main" theirs="feature/sync" version={0} run={(action) => (ran.push(action), run(action))} />
      <input aria-label="Something to type in" />
    </section>,
  );
  const side = (name: "mine" | "theirs") => within(document.querySelector<HTMLElement>(`.conflict-whole-side.${name}`)!);
  return { ran, side, user: person() };
}

describe("a conflicted file one side deleted", () => {
  it("says who changed it and who deleted it, and shows what changed", async () => {
    const { side } = show("theirsDeleted");
    expect(screen.getByRole("heading").textContent).toBe("You changed this file, and feature/sync deleted it");
    expect(await side("mine").findByText("Version 3 added drafts.")).toBeTruthy();
    expect(diff).toHaveBeenCalledWith("/work/notebook", { kind: "conflict", from: "base", to: "mine" }, "docs/storage.md");
    expect(diff).toHaveBeenCalledTimes(1);
    expect(side("theirs").getByText("Deleted here")).toBeTruthy();
    expect(await side("mine").findByText("Save drafts as you type · Maya Chen, 2 hours ago")).toBeTruthy();
    expect(await side("theirs").findByText("Move the storage notes to the wiki · Priya Nair, 1 hour ago")).toBeTruthy();
  });

  it("keeps it or deletes it, by its buttons", async () => {
    const { ran, side, user } = show("theirsDeleted");
    await user.click(side("mine").getByRole("button", { name: "Keep the file" }));
    await user.click(side("theirs").getByRole("button", { name: "Delete it" }));
    expect(ran).toEqual([
      { kind: "resolveConflicts", paths: ["docs/storage.md"], keep: "mine" },
      { kind: "resolveConflicts", paths: ["docs/storage.md"], keep: "theirs" },
    ]);
  });

  it("is the other way round when you deleted it", async () => {
    const { side } = show("mineDeleted");
    expect(screen.getByRole("heading").textContent).toBe("You deleted this file, and feature/sync changed it");
    expect(side("mine").getByRole("button").textContent).toBe("Delete it1");
    expect(side("theirs").getByRole("button").textContent).toBe("Keep the file2");
    await side("theirs").findByText("Version 3 added drafts.");
    expect(diff).toHaveBeenCalledWith("/work/notebook", { kind: "conflict", from: "base", to: "theirs" }, "docs/storage.md");
  });

  it("takes 1 and 2, but not while typing", async () => {
    const { ran, user } = show("theirsDeleted");
    await user.click(screen.getByLabelText("Something to type in"));
    await user.keyboard("1");
    expect(ran).toEqual([]);
    await user.click(document.body);
    await user.keyboard("2");
    expect(ran).toEqual([{ kind: "resolveConflicts", paths: ["docs/storage.md"], keep: "theirs" }]);
  });

  it("does it once, however many times it's pressed while git works", async () => {
    const git = later<void>();
    const { ran, user } = show("theirsDeleted", () => git.promise);
    await user.keyboard("1");
    await user.keyboard("2");
    expect(ran).toHaveLength(1);
    git.resolve();
    await waitFor(() => expect(screen.getAllByRole<HTMLButtonElement>("button").some((button) => button.disabled)).toBe(false));
  });

  it("only offers deleting a file neither side has", () => {
    const { side } = show("bothDeleted");
    expect(screen.getByRole("heading").textContent).toBe("Both sides deleted this file");
    expect([side("mine").getByRole("button").textContent, side("theirs").getByRole("button").textContent]).toEqual(["Delete it1", "Delete it2"]);
    expect(diff).not.toHaveBeenCalled();
  });

  it("shows a file that isn't text by its size, and why it can't be read", async () => {
    diff.mockResolvedValue(changes({ binary: true, hunks: [], sizeBefore: 2048, sizeAfter: 4096 }));
    const { side } = show("onlyMine");
    expect(screen.getByRole("heading").textContent).toBe("Only main has this file");
    expect(await side("mine").findByText(/KB/)).toBeTruthy();
  });

  it("says why it couldn't be read, and does without knowing who changed it", async () => {
    diff.mockRejectedValue(new Error("no such blob"));
    commits.mockRejectedValue(new Error("no history"));
    const { side } = show("theirsDeleted");
    expect(await side("mine").findByText(/no such blob/)).toBeTruthy();
    expect(side("mine").getByRole<HTMLButtonElement>("button").disabled).toBe(false);
  });
});
