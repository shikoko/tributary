// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { conflictCommits, conflictText, fileDiff, type Action, type SideCommit, type WholeBecause } from "../../api";
import { forgetChoices } from "../../lib/conflictChoices";
import { person, render, screen, waitFor, within } from "../../test/interface";
import { ConflictEditor } from "./ConflictEditor";

vi.mock("../../api", async (original) => ({ ...(await original<typeof import("../../api")>()), conflictText: vi.fn(), conflictCommits: vi.fn(), fileDiff: vi.fn() }));
const read = vi.mocked(conflictText);
const commits = vi.mocked(conflictCommits);

const block = (mine: string, theirs: string) => `<<<<<<< HEAD\n${mine}=======\n${theirs}>>>>>>> feature/sync\n`;
const THREE = `const DATABASE = "notebook";
${block("const VERSION = 3;\n", "const VERSION = 4;\n")}open();
${block('  drafts("id");\n  keep();\n', '  trash("id");\n')}close();
${block("", "// Later\n")}`;
const by = (summary: string): SideCommit => ({ id: summary, summary, author: "Maya Chen", time: Date.now() / 1000 - 7200 });

beforeEach(() => {
  read.mockReset().mockResolvedValue({ text: THREE, whole: null, theirsFirst: false });
  commits.mockReset().mockResolvedValue({ mine: null, theirs: null, conflicts: [] });
});
afterEach(() => forgetChoices("/work/notebook"));

async function show(path = "src/store.ts", next: string | null = null) {
  const ran: Action[] = [];
  const editor = (path: string, version = 0) => (
    <section className="diff-view">
      <div className="diff-body">
        <ConflictEditor repoPath="/work/notebook" path={path} mine="main" theirs="feature/sync" version={version} run={(action) => void ran.push(action)} next={next} />
      </div>
    </section>
  );
  const { rerender, unmount } = render(editor(path));
  const saves = next ? `Save and go to ${next.split("/").pop()}` : "Save and mark resolved";
  await screen.findByRole("button", { name: saves });
  const card = (number: number) => screen.getByRole("region", { name: `Conflict ${number} of 3` });
  return {
    ran,
    rerender: (path: string, version?: number) => rerender(editor(path, version)),
    unmount,
    card,
    /** A card's buttons, by their names. */
    button: (number: number, name: string) => within(card(number)).getByRole("button", { name: new RegExp(`^${name}`) }),
    tick: (number: number, line: string) => within(card(number)).getByRole("checkbox", { name: line }) as HTMLInputElement,
    /** The one being worked on. */
    current: () => screen.queryAllByRole("region").findIndex((region) => region.getAttribute("aria-current") === "true") + 1,
    bar: () => document.querySelector(".conflict-bar")!.textContent,
    result: (number: number) => card(number).querySelector(".conflict-result")?.textContent,
    save: () => screen.getByRole("button", { name: saves }) as HTMLButtonElement,
    user: person(),
  };
}

describe("a file's conflicts", () => {
  it("shows both sides, with the words that differ marked", async () => {
    const { card, bar, current } = await show();
    expect(bar()).toContain("Conflict 1 of 3");
    expect(bar()).toContain("3 left");
    expect(current()).toBe(1);
    const side = (name: string) => card(1).querySelector(`.conflict-lines.${name}`)!;
    expect(side("mine").textContent).toBe("const VERSION = 3;");
    expect(side("theirs").textContent).toBe("const VERSION = 4;");
    expect([...card(1).querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["3", "4"]);
    // The spaces all its lines start with take no room.
    expect(card(2).querySelector(".conflict-line")!.textContent).toBe('drafts("id");');
    expect(card(3).querySelector(".conflict-lines.mine")!.textContent).toBe("Nothing (these lines were removed)");
  });

  it("says who changed each one, on each side", async () => {
    commits.mockResolvedValue({ mine: by("Last"), theirs: null, conflicts: [{ mine: by("Add drafts"), theirs: null }, { mine: null, theirs: by("Add a trash") }] });
    const { card } = await show();
    const said = (number: number) => [...card(number).querySelectorAll(".conflict-side-commit")].map((line) => line.textContent!.trim());
    await waitFor(() => expect(said(1)).toEqual(["Add drafts · Maya Chen, 2 hours ago", ""]));
    expect(said(2)).toEqual(["", "Add a trash · Maya Chen, 2 hours ago"]);
    expect(said(3)).toEqual(["", ""]);
  });

  it("keeps your branch's lines as mine while rebasing", async () => {
    read.mockResolvedValue({ text: THREE, whole: null, theirsFirst: true });
    const { card } = await show();
    expect(card(1).querySelector(".conflict-lines.mine")!.textContent).toBe("const VERSION = 4;");
  });

  it("goes on to the next one when you take a side, and folds the one that's fixed", async () => {
    const { card, button, bar, current, result, save, user, ran } = await show();
    await user.click(button(1, "Use theirs"));
    expect(card(1).textContent).toContain("Theirs (feature/sync)");
    expect(result(1)).toBe("const VERSION = 4;");
    expect(card(1).querySelector(".conflict-sides")).toBeNull();
    expect(current()).toBe(2);
    expect(bar()).toContain("2 left");
    expect(save().disabled).toBe(true);
    await user.click(button(2, "Use both"));
    expect(card(2).textContent).toContain("Both: mine, then theirs");
    // There's nothing to take both of when a side removed the lines.
    expect(within(card(3)).queryByRole("button", { name: /^Use both/ })).toBeNull();
    await user.click(button(3, "Use mine"));
    expect(current()).toBe(0);
    expect(bar()).toContain("All 3 conflicts are fixed");
    // Saving is what's next: Enter does it.
    expect(document.activeElement).toBe(save());
    await user.keyboard("{Enter}");
    expect(ran).toEqual([
      { kind: "resolveWithText", file: "src/store.ts", text: 'const DATABASE = "notebook";\nconst VERSION = 4;\nopen();\n  drafts("id");\n  keep();\n  trash("id");\nclose();\n' },
    ]);
  });

  it("goes back to one that was left out before saying they're all fixed", async () => {
    const { button, current, user } = await show();
    await user.click(button(2, "Use mine"));
    expect(current()).toBe(3);
    await user.click(button(3, "Use theirs"));
    expect(current()).toBe(1);
  });

  it("takes single lines of both, and shows what you'll get", async () => {
    const { card, tick, button, current, result, bar, user } = await show();
    await user.click(tick(2, "keep();"));
    // Still on it: there may be more to tick.
    expect(current()).toBe(2);
    expect(bar()).toContain("2 left");
    expect(result(2)).toBe("  keep();");
    await user.click(tick(2, 'trash("id");'));
    expect(result(2)).toBe('  keep();\n  trash("id");');
    await user.click(button(2, "Swap order"));
    expect(result(2)).toBe('  trash("id");\n  keep();');
    await user.click(button(1, "Use mine"));
    expect(current()).toBe(3);
    expect(card(2).textContent).toContain("The lines you ticked");
    // Opened again, they're still ticked.
    await user.click(button(2, "Change"));
    expect([tick(2, 'drafts("id");').checked, tick(2, "keep();").checked]).toEqual([false, true]);
    await user.click(tick(2, "keep();"));
    await user.click(tick(2, 'trash("id");'));
    expect(result(2)).toBeUndefined();
  });

  it("lets you write one yourself, from what's chosen so far", async () => {
    const { card, button, tick, current, result, bar, user } = await show();
    await user.click(tick(2, "keep();"));
    await user.click(button(2, "Write it yourself"));
    const box = within(card(2)).getByRole("textbox") as HTMLTextAreaElement;
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("  keep();\n");
    // Not fixed until it's used, and nothing else can be picked over what's written.
    expect(bar()).toContain("3 left");
    expect((button(2, "Use mine") as HTMLButtonElement).disabled && tick(2, "keep();").disabled).toBe(true);
    await user.clear(box);
    await user.type(box, "keepAll(1);");
    await user.click(button(2, "Use this"));
    expect(result(2)).toBe("keepAll(1);");
    expect(card(2).textContent).toContain("Edited");
    expect(current()).toBe(3);
  });

  it("answers the keys for the one you're on", async () => {
    const { card, current, result, bar, user } = await show();
    await user.keyboard("2");
    expect([result(1), current()]).toEqual(["const VERSION = 4;", 2]);
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(current()).toBe(1);
    await user.keyboard("1");
    expect([result(1), current()]).toEqual(["const VERSION = 3;", 2]);
    await user.keyboard("e");
    // Digits are typed now, not picked.
    await user.keyboard("123");
    expect((within(card(2)).getByRole("textbox") as HTMLTextAreaElement).value).toBe('  drafts("id");\n  keep();\n  trash("id");\n123');
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(current()).toBe(3);
    // 3 takes both, which there aren't.
    await user.keyboard("3");
    expect(bar()).toContain("1 left");
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(current()).toBe(3);
  });

  it("says which file saving goes on to", async () => {
    const { ran, save, user } = await show("src/store.ts", "src/lib/search.ts");
    await user.click(screen.getByRole("button", { name: "All theirs" }));
    expect(save().textContent).toBe("Save and go to search.ts");
    await user.click(save());
    expect(ran).toHaveLength(1);
  });

  it("opens at the first conflict that's left", async () => {
    const { button, unmount, user } = await show();
    await user.click(button(1, "Use mine"));
    unmount();
    const to = vi.spyOn(Element.prototype, "scrollTo");
    const again = await show();
    expect(again.current()).toBe(2);
    // Straight there: nothing slides past, and the keyboard's place isn't moved.
    expect(to.mock.calls.every(([options]) => (options as ScrollToOptions).behavior === "instant")).toBe(true);
    expect(document.activeElement).toBe(document.body);
    to.mockRestore();
  });

  it("takes a side for the ones that are left, then for all of them", async () => {
    const { button, result, save, user } = await show();
    await user.click(button(1, "Use theirs"));
    await user.click(screen.getByRole("button", { name: "All mine" }));
    expect(result(1)).toBe("const VERSION = 4;");
    expect(result(2)).toBe('  drafts("id");\n  keep();');
    expect(save().disabled).toBe(false);
    await user.click(screen.getByRole("button", { name: "All mine" }));
    expect(result(1)).toBe("const VERSION = 3;");
  });

  it("keeps what you chose when you go to another file and back, or close it", async () => {
    const { button, card, bar, rerender, unmount, user } = await show();
    await user.click(button(1, "Use theirs"));
    await user.keyboard("e");
    await user.type(within(card(2)).getByRole("textbox"), "x");
    rerender("src/search.ts");
    await waitFor(() => expect(bar()).toContain("3 left"));
    rerender("src/store.ts");
    await waitFor(() => expect(bar()).toContain("2 left"));
    unmount();
    const again = await show();
    expect(again.result(1)).toBe("const VERSION = 4;");
    // What was being written, too.
    expect((within(again.card(2)).getByRole("textbox") as HTMLTextAreaElement).value).toContain('trash("id");\nx');
    expect(again.current()).toBe(2);
  });

  it("keeps the choices that still fit when the file changes", async () => {
    const { button, rerender, bar, user } = await show();
    await user.click(button(1, "Use theirs"));
    read.mockResolvedValue({ text: `// New at the top\n${THREE.replace("keep();", "keepAll();")}`, whole: null, theirsFirst: false });
    rerender("src/store.ts", 1);
    await screen.findByText("keepAll", { exact: false });
    expect(bar()).toContain("2 left");
  });

  it("has only what one conflict needs", async () => {
    read.mockResolvedValue({ text: block("a\n", "b\n"), whole: null, theirsFirst: false });
    await show();
    const bar = within(document.querySelector<HTMLElement>(".conflict-bar")!);
    expect(bar.getAllByRole("button").map((button) => button.textContent)).toEqual(["Save and mark resolved"]);
    expect(bar.getByText("1 conflict")).toBeTruthy();
  });
});

describe("a file whose conflicts can't be fixed here", () => {
  const shown = async (text: string | null, whole: WholeBecause | null = null) => {
    read.mockResolvedValue({ text, whole, theirsFirst: false });
    const ran: Action[] = [];
    render(<ConflictEditor repoPath="/work/notebook" path="a" mine="main" theirs="x" version={0} run={(action) => void ran.push(action)} next={null} />);
    return ran;
  };

  it("takes one side of it whole, and says why", async () => {
    vi.mocked(fileDiff).mockReset().mockRejectedValue("It can't be read");
    const ran = await shown(null, "tooBig");
    expect(await screen.findByText("It's too big to combine them here, so keep one, or use a merge tool")).toBeTruthy();
    await person().click(screen.getByRole("button", { name: "Use theirs" }));
    expect(ran).toEqual([{ kind: "resolveConflicts", paths: ["a"], keep: "theirs" }]);
  });

  it("says when its markers don't add up", async () => {
    await shown("<<<<<<< HEAD\n");
    expect(await screen.findByText("The conflict markers don't add up")).toBeTruthy();
  });

  it("stages one whose conflicts were fixed elsewhere", async () => {
    const ran = await shown("fixed\n");
    await person().click(await screen.findByRole("button", { name: "Mark as resolved" }));
    expect(ran).toEqual([{ kind: "stage", paths: ["a"] }]);
  });

  it("says when it can't be read", async () => {
    read.mockRejectedValue(new Error("gone"));
    render(<ConflictEditor repoPath="/work/notebook" path="a" mine="main" theirs="x" version={0} run={() => {}} next={null} />);
    expect(await screen.findByText("Couldn't read the file")).toBeTruthy();
  });
});
