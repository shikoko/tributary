// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { EMPTY_DRAFT } from "../components/WorktreeDetails";
import { act } from "../test/interface";
import { useDraft } from "./useDraft";

const LINK = "C:\\sources\\notebook";
const INSIDE = "\\\\wsl$\\Debian\\home\\sam\\notebook";
const draft = (summary: string) => ({ ...EMPTY_DRAFT, summary });

beforeEach(() => localStorage.clear());

// The app shows a repository and brings back its message in one go, so both are in one act.
it("brings back the message you were writing in each repository", () => {
  localStorage.setItem("tributary.commitDrafts", JSON.stringify({ "/work/feast": draft("Fix the menu") }));
  const { result, rerender } = renderHook(({ path }: { path: string | null }) => useDraft(path), { initialProps: { path: null as string | null } });
  act(() => {
    result.current.restore("/work/feast");
    rerender({ path: "/work/feast" });
  });
  expect(result.current.draft.summary).toBe("Fix the menu");
  act(() => {
    result.current.restore("/work/site");
    rerender({ path: "/work/site" });
  });
  expect(result.current.draft).toEqual(EMPTY_DRAFT);
  act(() => {
    result.current.restore("/work/feast");
    rerender({ path: "/work/feast" });
  });
  expect(result.current.draft.summary).toBe("Fix the menu");
});

it("brings back one written by the link the repository was opened by, unless there's one by its path", () => {
  localStorage.setItem("tributary.commitDrafts", JSON.stringify({ [LINK]: draft("By the link") }));
  const { result, rerender } = renderHook(({ path }: { path: string | null }) => useDraft(path), { initialProps: { path: null as string | null } });
  act(() => {
    result.current.restore(INSIDE, LINK);
    rerender({ path: INSIDE });
  });
  expect(result.current.draft.summary).toBe("By the link");
  act(() => result.current.setDraft(draft("Changed since")));
  // Opened by the link again: what's by its own path is the newer one.
  act(() => result.current.restore(INSIDE, LINK));
  expect(result.current.draft.summary).toBe("Changed since");
});
