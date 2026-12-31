// @vitest-environment happy-dom
import { fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, DiffLine, FileChange, FileDiff } from "../../api";
import type { DiffTarget } from "../../lib/diffTargets";
import { act, person, render, screen, waitFor, within } from "../../test/interface";
import { DiffView } from "./DiffView";

const loadDiff = vi.hoisted(() => vi.fn());
vi.mock("../../lib/fileDiffs", () => ({ loadDiff, getReady: () => {} }));
vi.mock("../../lib/diffTools", async (original) => ({ ...(await original<typeof import("../../lib/diffTools")>()), useDiffTools: () => null }));
vi.mock("../../lib/codeOwners", async (original) => ({ ...(await original<typeof import("../../lib/codeOwners")>()), useCodeOwners: () => [] }));

const line = (kind: DiffLine["kind"], old: number | null, after: number | null, text: string) => ({ kind, old, new: after, text });
const diff = {
  path: "src/store.ts",
  additions: 3,
  deletions: 1,
  binary: false,
  tooLarge: false,
  lfs: false,
  media: null,
  submodule: null,
  hunks: [
    { section: "", lines: [line("context", 6, 6, "before"), line("removed", 7, null, "PAGE_SIZE = 200"), line("added", null, 7, "PAGE_SIZE = 100"), line("added", null, 8, "BLOCKED_AFTER = 3000"), line("context", 8, 9, "after")] },
    { section: "", lines: [line("context", 20, 21, "far"), line("added", null, 22, "await save()")] },
  ],
} as unknown as FileDiff;

const target = (kind: "staged" | "unstaged", file: Partial<FileChange> = {}): DiffTarget => ({
  file: { path: "src/store.ts", oldPath: null, status: "modified", ...file } as FileChange,
  source: { kind },
  label: kind,
});

/** A file's changes on screen, what's run from them, whether they were closed, and loading them again. */
async function shown(kind: "staged" | "unstaged" = "unstaged", file?: Partial<FileChange>) {
  const ran: Action[] = [];
  const onClose = vi.fn();
  const notify = vi.fn();
  const targets = [target(kind, file)];
  const view = (version: number) => (
    <DiffView
      repoPath="/demo/notebook"
      targets={targets}
      index={0}
      onIndex={() => {}}
      onClose={onClose}
      run={(action) => void ran.push(action)}
      version={version}
      onChooseTool={() => {}}
      sides={{ mine: "main", theirs: "sync" }}
      onBlame={() => {}}
      notify={notify}
    />
  );
  const { rerender } = render(view(0));
  await waitFor(() => cell("PAGE_SIZE = 100"));
  /** As when the file changed on disk: `next` is what's in it now. */
  const reload = async (next: FileDiff) => {
    loadDiff.mockResolvedValue(next);
    await act(async () => rerender(view(1)));
  };
  return { ran, onClose, notify, reload };
}

/** A line's code, in pieces (its changed words are marked). */
function cell(text: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>(".diff-text")].find((each) => each.textContent === text);
  if (!found) throw new Error(`"${text}" isn't shown`);
  return found;
}
/** The first or last of the text in a line. */
function textIn(text: string, which: "first" | "last"): Node {
  let node: Node = cell(text);
  while (node.nodeType !== Node.TEXT_NODE) node = (which === "first" ? node.firstChild : node.lastChild)!;
  return node;
}
/** Selects the code from one line to another. */
async function select(from: string, to = from) {
  await act(async () => {
    const range = document.createRange();
    range.setStart(textIn(from, "first"), 1);
    range.setEnd(textIn(to, "last"), 2);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
}
const press = (key: string, more: KeyboardEventInit = {}) => act(async () => void fireEvent.keyDown(document.body, { key, code: `Key${key.toUpperCase()}`, ...more }));
const bar = () => screen.queryByRole("toolbar", { name: "Chosen lines" });
const lines = (added: number[], removed: number[], mode: string) => ({ kind: "applyLines", file: "src/store.ts", mode, added, removed });

beforeEach(() => {
  localStorage.clear();
  document.getSelection()?.removeAllRanges();
  loadDiff.mockReset().mockResolvedValue(diff);
});

describe("selecting text in your changes", () => {
  it("brings up the bar for its lines, with each button's key, leaving unchanged lines out", async () => {
    const { ran } = await shown();
    expect(bar()).toBeNull();
    await select("before", "BLOCKED_AFTER = 3000");
    expect(bar()!.textContent).toBe("3 lines selectedDiscardRStage 3 linesS");
    await person().click(within(bar()!).getByRole("button", { name: "Stage 3 lines" }));
    expect(ran).toEqual([lines([7, 8], [7], "stage")]);
    // The text is let go: other lines are there once they're staged.
    expect(document.getSelection()!.rangeCount).toBe(0);
  });

  it("shows no bar for unchanged lines alone", async () => {
    const { ran } = await shown();
    await select("before");
    expect(bar()).toBeNull();
    await press("s");
    expect(ran).toEqual([]);
  });

  it("stages with S and discards with R, whole lines even when only a part is selected", async () => {
    const { ran } = await shown();
    await select("PAGE_SIZE = 100");
    await press("s");
    await select("PAGE_SIZE = 200");
    await press("r");
    await press("s");
    expect(ran).toEqual([lines([7], [], "stage"), lines([], [7], "discard")]);
  });

  it("does it to all of the hunk with Shift, in each hunk the text is in", async () => {
    const { ran } = await shown();
    await select("PAGE_SIZE = 100");
    await press("S", { shiftKey: true });
    await select("BLOCKED_AFTER = 3000", "far");
    await press("R", { shiftKey: true });
    // Unchanged lines are in a hunk too.
    await select("far");
    await press("S", { shiftKey: true });
    expect(ran).toEqual([lines([7, 8], [7], "stage"), lines([7, 8, 22], [7], "discard"), lines([22], [], "stage")]);
  });

  it("unstages with U what's staged, and nothing else", async () => {
    const { ran } = await shown("staged");
    await select("PAGE_SIZE = 200", "PAGE_SIZE = 100");
    expect(bar()!.textContent).toBe("2 lines selectedUnstage 2 linesU");
    await press("s");
    await press("r");
    expect(ran).toEqual([]);
    await press("u");
    expect(ran).toEqual([lines([7], [7], "unstage")]);
  });

  it("leaves keys pressed with Ctrl, held down or typed in a field alone", async () => {
    const { ran } = await shown();
    await select("PAGE_SIZE = 100");
    await press("r", { ctrlKey: true });
    await press("s", { metaKey: true });
    await press("s", { altKey: true });
    await press("s", { repeat: true });
    const field = document.body.appendChild(document.createElement("textarea"));
    await act(async () => void fireEvent.keyDown(field, { key: "s", code: "KeyS" }));
    field.remove();
    expect(ran).toEqual([]);
  });

  it("lets go of the text with Esc or the bar's cross, before Esc closes the changes", async () => {
    const { onClose } = await shown();
    await select("PAGE_SIZE = 100");
    await press("Escape");
    expect(bar()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await select("PAGE_SIZE = 100");
    await person().click(within(bar()!).getByRole("button", { name: "Let go of the chosen lines" }));
    expect(bar()).toBeNull();
    await press("Escape");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("lets go of the text with Esc before the files selected beside the changes, which come before closing", async () => {
    const { onClose } = await shown();
    const list = document.body.appendChild(document.createElement("div"));
    list.dataset.filesSelected = "";
    await select("PAGE_SIZE = 100");
    await press("Escape");
    expect(bar()).toBeNull();
    await press("Escape");
    expect(onClose).not.toHaveBeenCalled();
    list.remove();
    await press("Escape");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("waits for the end of a drag to show the bar", async () => {
    await shown();
    await act(async () => void fireEvent.pointerDown(cell("PAGE_SIZE = 200"), { button: 0 }));
    await select("PAGE_SIZE = 200", "PAGE_SIZE = 100");
    expect(bar()).toBeNull();
    await act(async () => void fireEvent.pointerUp(cell("PAGE_SIZE = 100"), { button: 0 }));
    expect(bar()!.textContent).toContain("2 lines selected");
  });

  it("still waits when the changes are loaded again during the drag", async () => {
    const { reload } = await shown();
    await act(async () => void fireEvent.pointerDown(cell("PAGE_SIZE = 200"), { button: 0 }));
    await select("PAGE_SIZE = 200", "PAGE_SIZE = 100");
    const [first, ...others] = diff.hunks!;
    await reload({ ...diff, additions: 4, hunks: [{ ...first, lines: [...first.lines, line("added", null, 10, "CHANGED_MEANWHILE")] }, ...others] });
    cell("CHANGED_MEANWHILE");
    expect(bar()).toBeNull();
    await select("PAGE_SIZE = 200", "BLOCKED_AFTER = 3000");
    expect(bar()).toBeNull();
    await act(async () => void fireEvent.pointerUp(cell("BLOCKED_AFTER = 3000"), { button: 0 }));
    expect(bar()!.textContent).toContain("3 lines selected");
  });

  it("says why a key did nothing where lines can't be staged on their own", async () => {
    const { ran, notify } = await shown("unstaged", { status: "untracked" });
    await press("s");
    expect(notify).not.toHaveBeenCalled();
    await select("PAGE_SIZE = 100");
    expect(bar()).toBeNull();
    await press("s");
    expect(notify).toHaveBeenCalledExactlyOnceWith("Stage the new file first, then choose its lines");
    expect(ran).toEqual([]);
  });
});

describe("lines chosen by their numbers", () => {
  const choose = (text: string) =>
    act(async () => {
      const number = cell(text).closest(".diff-row")!.querySelectorAll(".diff-number")[1];
      fireEvent.pointerDown(number, { button: 0 });
      fireEvent.pointerUp(number, { button: 0 });
    });

  it("have the same keys, and Shift for their hunk", async () => {
    const { ran } = await shown();
    await choose("BLOCKED_AFTER = 3000");
    expect(bar()!.textContent).toBe("1 line chosenDiscardRStage 1 lineS");
    await press("s");
    await press("S", { shiftKey: true });
    expect(ran).toEqual([lines([8], [], "stage"), lines([7, 8], [7], "stage")]);
  });

  it("give way to text selected after, and come back when it's let go", async () => {
    const { ran } = await shown();
    await choose("await save()");
    await select("PAGE_SIZE = 200", "PAGE_SIZE = 100");
    expect(bar()!.textContent).toContain("2 lines selected");
    await press("Escape");
    expect(bar()!.textContent).toContain("1 line chosen");
    await press("s");
    expect(ran).toEqual([lines([22], [], "stage")]);
  });

  it("let go of selected text when one is chosen", async () => {
    await shown();
    await select("PAGE_SIZE = 100");
    await choose("await save()");
    expect(bar()!.textContent).toContain("1 line chosen");
  });
});
