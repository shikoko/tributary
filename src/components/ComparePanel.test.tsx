// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileChange } from "../api";
import type { Comparing } from "../app/useComparison";
import { person, render, screen, within } from "../test/interface";
import { ComparePanel } from "./ComparePanel";

vi.mock("../lib/actorNames", async (original) => ({ ...(await original<typeof import("../lib/actorNames")>()), useActorNames: () => new Map() }));

const FILES = ["package.json", "src/note.ts", "src/ui/filter.tsx", "src/ui/tag.tsx"];
const change = (path: string): FileChange => ({ path, oldPath: null, status: "modified" }) as FileChange;

/** main compared with feature/sync, which changes `paths`. */
function comparing(paths: string[], key = "one"): Comparing {
  return {
    repoPath: "/notebook",
    key,
    request: { from: { id: "a1", label: "main" }, to: { id: "b2", label: "feature/sync" }, split: false },
    comparison: { base: "a1", files: paths.map(change), onlyFrom: 0, onlyTo: 2, splitAt: null },
    error: null,
    compare: vi.fn(),
    close: vi.fn(),
    setSplit: vi.fn(),
    swap: vi.fn(),
  } as unknown as Comparing;
}

const onOpenFile = vi.fn();
const panel = (of: Comparing) => <ComparePanel comparing={of} onOpenFile={onOpenFile} isShown={() => false} onSelect={() => {}} hasCommit={() => false} history={{ showing: false, onShow: () => {}, onClose: () => {} }} />;

/** What each row of the files says, folders with a slash after them. */
const rows = () =>
  [...document.querySelectorAll(".compare-panel .file")].map((row) => {
    const folder = row.querySelector(".file-folder-name");
    return folder ? `${folder.textContent}/` : row.querySelector(".file-name")?.textContent;
  });

beforeEach(() => {
  localStorage.clear();
  onOpenFile.mockReset();
});

describe("the files that differ between two commits", () => {
  it("are a list, with the switch at the end of how many there are", () => {
    render(panel(comparing(FILES)));
    const heading = screen.getByRole("heading", { name: "4 different files" });
    const choice = within(heading.parentElement!).getByRole("group", { name: "Show the files" });
    expect(within(choice).getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("true");
    expect(rows()).toEqual(["package.json", "note.ts", "filter.tsx", "tag.tsx"]);
  });

  it("are in their folders as a tree, which fold and open", async () => {
    render(panel(comparing(FILES)));
    const user = person();
    await user.click(screen.getByRole("button", { name: "Tree" }));
    expect(rows()).toEqual(["src/", "ui/", "filter.tsx", "tag.tsx", "note.ts", "package.json"]);
    await user.click(screen.getByRole("button", { name: "ui" }));
    expect(rows()).toEqual(["src/", "ui/", "note.ts", "package.json"]);
    await user.click(screen.getByRole("button", { name: "ui" }));
    expect(rows()).toHaveLength(6);
  });

  it("open their changes from the tree too", async () => {
    render(panel(comparing(FILES)));
    const user = person();
    await user.click(screen.getByRole("button", { name: "Tree" }));
    await user.click(screen.getByText("tag.tsx"));
    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith(change("src/ui/tag.tsx"));
  });

  it("keep the choice for the next comparison, with every folder open again", async () => {
    const first = render(panel(comparing(FILES)));
    const user = person();
    await user.click(screen.getByRole("button", { name: "Tree" }));
    await user.click(screen.getByRole("button", { name: "src" }));
    expect(rows()).toEqual(["src/", "package.json"]);
    first.rerender(panel(comparing(FILES, "two")));
    expect(rows()).toEqual(["src/", "ui/", "filter.tsx", "tag.tsx", "note.ts", "package.json"]);
    first.unmount();
    render(panel(comparing(["docs/a.md", "docs/b.md"], "three")));
    expect(rows()).toEqual(["docs/", "a.md", "b.md"]);
  });

  it("have no switch when there's only one", () => {
    render(panel(comparing(["src/note.ts"])));
    expect(screen.getByRole("heading", { name: "1 different file" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Show the files" })).toBeNull();
  });

  it("are narrowed down in the tree, where there are many", async () => {
    render(panel(comparing([...FILES, ...Array.from({ length: 30 }, (_, i) => `docs/page-${i}.md`)])));
    const user = person();
    await user.click(screen.getByRole("button", { name: "Tree" }));
    await user.type(screen.getByRole("textbox"), "tag");
    expect(rows()).toEqual(["src/ui/", "tag.tsx"]);
  });
});
