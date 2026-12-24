import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import english from "../../i18n/locales/en.json";
import { applyMessages, ENGLISH, t, type Messages } from "../../i18n";
import { AmendNote, commitChoices, CommitLabel } from "./CommitButton";

const files = import.meta.glob<Messages>("../../i18n/locales/*.json", { eager: true, import: "default" });
const languages = Object.entries(files).map(([path, messages]) => [path.replace(/^.*\//, "").replace(/\.json$/, ""), messages] as const);

/** Languages written without spaces between words. */
const UNSPACED = new Set(["zh", "ja", "th", "lo", "km", "my"]);

/** The Commit button's words as CommitBox puts them, for `count` staged files. */
function start(count: number): string {
  return t("commitBox.commitValue", { value: t("count.file", { count }) }).trim();
}

function label(words: string, branch: string | null): string {
  return renderToStaticMarkup(<CommitLabel start={words} branch={branch} />);
}

afterEach(() => applyMessages(ENGLISH, english));

describe("the Commit button", () => {
  it("has a space between the files and the branch they go to", () => {
    expect(label(start(1), "main")).toBe('<span class="button-label">Commit 1 file to <span class="commit-branch">main</span></span>');
    expect(label(start(3), "feature/welcome-tour")).toBe('<span class="button-label">Commit 3 files to <span class="commit-branch">feature/welcome-tour</span></span>');
  });

  it("names no branch when there isn't one", () => {
    expect(label(start(1), null)).toBe('<span class="button-label">Commit 1 file</span>');
  });

  for (const [code, messages] of languages) {
    const spaced = !UNSPACED.has(code.split("-")[0]);
    it(`has ${spaced ? "one space" : "no space"} between the files and the branch in ${code}`, () => {
      applyMessages(code, messages);
      const words = start(1);
      const html = label(words, "main");
      const opening = `<span class="button-label">${words}`;
      expect(html.startsWith(opening), html).toBe(true);
      const after = html.slice(opening.length);
      expect(after, html).toMatch(spaced ? /^ \S/ : /^\S/);
      expect(html).toContain('<span class="commit-branch">main</span>');
    });
  }
});

describe("the Commit button's menu", () => {
  const calls: string[] = [];
  const on = { here: () => calls.push("here"), newBranch: () => calls.push("newBranch"), amend: () => calls.push("amend") };
  const state = { branch: "main", newBranch: false, amend: false, canBranch: true, canAmend: true, pushed: null };
  const detail = (item: { detail?: unknown }) => (typeof item.detail === "string" ? item.detail : renderToStaticMarkup(<>{item.detail}</>));

  it("offers the branch you're on, a new branch, and amending the last commit, apart", () => {
    const items = commitChoices(state, on);
    expect(items.map((item) => item.label)).toEqual(["Commit to main", "Commit to a new branch…", "Amend the last commit"]);
    expect(items.map((item) => !!item.separated)).toEqual([false, false, true]);
    expect(items.map((item) => !!item.checked)).toEqual([true, false, false]);
    expect(detail(items[2])).toBe("Add these changes to the last commit");
    expect(items.every((item) => !item.disabled)).toBe(true);
  });

  it("ticks the one that's chosen", () => {
    expect(commitChoices({ ...state, newBranch: true }, on).map((item) => !!item.checked)).toEqual([false, true, false]);
    expect(commitChoices({ ...state, amend: true }, on).map((item) => !!item.checked)).toEqual([false, false, true]);
  });

  it("says when the last commit is already pushed, as a warning", () => {
    const amend = commitChoices({ ...state, pushed: "origin/feature/welcome-tour" }, on)[2];
    expect(detail(amend)).toBe('<span class="bad">Already pushed to origin/feature/welcome-tour</span>');
    // Not known yet: nothing said.
    expect(detail(commitChoices({ ...state, pushed: undefined }, on)[2])).toBe("Add these changes to the last commit");
  });

  it("can't amend before the first commit, nor branch off without one", () => {
    const items = commitChoices({ ...state, canAmend: false, canBranch: false }, on);
    expect(items.map((item) => !!item.disabled)).toEqual([false, true, true]);
  });

  it("commits without a branch when none is checked out", () => {
    const items = commitChoices({ ...state, branch: null }, on);
    expect(items[0].label).toBe("Commit here, without a branch");
    expect(items[0].detail).toBeUndefined();
    expect(items[1].detail).toBe("Your changes move to it");
  });

  it("runs what each one does", () => {
    calls.length = 0;
    for (const item of commitChoices(state, on)) item.onSelect();
    expect(calls).toEqual(["here", "newBranch", "amend"]);
  });
});

describe("the note while amending", () => {
  const note = (pushed: string | null | undefined) => renderToStaticMarkup(<AmendNote pushed={pushed} onCancel={() => {}} />);

  it("says what amending does, with Cancel", () => {
    const html = note(null);
    expect(html).toContain('class="commit-amend"');
    expect(html).toContain("Amending the last commit");
    expect(html).toContain('title="Make a new commit instead">Cancel</button>');
    expect(html).toContain("Your staged changes go into it, with this message.");
    expect(html).not.toContain("force push");
  });

  it("warns that a pushed commit will need a force push", () => {
    const html = note("origin/main");
    expect(html).toContain('class="commit-amend pushed"');
    expect(html).toContain("It&#x27;s already pushed to origin/main. After you amend it, you&#x27;ll need to force push.");
  });

  it("looks as usual while it isn't known yet", () => {
    expect(note(undefined)).toBe(note(null));
  });
});
