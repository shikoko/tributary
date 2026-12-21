// @vitest-environment happy-dom
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Action, Operation, RepoSnapshot } from "../api";
import { EMPTY_DRAFT, type CommitDraft } from "../components/worktree/CommitBox";
import { act, render } from "../test/interface";
import { carryOnAction, useCarryOn } from "./useCarryOn";

const operation = (kind: Operation["kind"], message: string | null): Operation => ({ kind, message, branch: null, mine: null, theirs: null, editing: null, progress: null });
const draft = (summary: string, description = ""): CommitDraft => ({ summary, description, amend: false });
const PREPARED = "Merge branch 'feature/sync'\n\nWith its tests.\n";

describe("carrying on with what stopped", () => {
  it("continues with the message git prepared", () => {
    for (const written of [EMPTY_DRAFT, draft("Merge branch 'feature/sync'", "With its tests.")]) {
      expect(carryOnAction(operation("merge", PREPARED), written)).toEqual({ kind: "continueOperation" });
    }
  });

  it("commits a merge with the message you changed", () => {
    expect(carryOnAction(operation("merge", PREPARED), draft("Merge the sync work", " By Maya. "))).toEqual({ kind: "commit", message: "Merge the sync work\n\nBy Maya.", amend: false });
    expect(carryOnAction(operation("merge", null), draft("Merge the sync work"))).toEqual({ kind: "commit", message: "Merge the sync work", amend: false });
  });

  it("only continues a rebase: git has its commits' messages", () => {
    expect(carryOnAction(operation("rebase", "Sync"), draft("Something else"))).toEqual({ kind: "continueOperation" });
  });
});

describe("the commit box after it", () => {
  /** A repository whose stopped operation changes, and what's in its commit box. */
  function box(first: Operation | null, written: CommitDraft, works = true) {
    const ran: Action[] = [];
    const run = vi.fn(async (action: Action) => (ran.push(action), works));
    const now = { draft: written, carryOn: async () => {} };
    function Box({ path, operation }: { path: string; operation: Operation | null }) {
      const [draft, setDraft] = useState(written);
      now.draft = draft;
      now.carryOn = useCarryOn({ path, operation } as RepoSnapshot, { draft, setDraft, restore: () => {} }, run);
      return null;
    }
    const { rerender } = render(<Box path="/work/notebook" operation={first} />);
    return { ran, now, goes: (operation: Operation | null, path = "/work/notebook") => rerender(<Box path={path} operation={operation} />) };
  }

  it("is emptied once the merge is committed with your message", async () => {
    const { ran, now } = box(operation("merge", PREPARED), draft("Merge the sync work"));
    await act(() => now.carryOn());
    expect(ran.map((action) => action.kind)).toEqual(["commit"]);
    expect(now.draft).toEqual(EMPTY_DRAFT);
  });

  it("keeps your message when it can't be committed", async () => {
    const { now } = box(operation("merge", PREPARED), draft("Merge the sync work"), false);
    await act(() => now.carryOn());
    expect(now.draft.summary).toBe("Merge the sync work");
  });

  it("goes from one commit's message to the next one's", () => {
    const { now, goes } = box(operation("rebase", "Version 4\n"), draft("Version 4"));
    goes(operation("rebase", "Move the note model\n\nOut of the store.\n"));
    expect(now.draft).toEqual(draft("Move the note model", "Out of the store."));
    goes(null);
    expect(now.draft).toEqual(EMPTY_DRAFT);
  });

  it("leaves a message you changed, and another repository's", () => {
    const changed = box(operation("rebase", "Version 4\n"), draft("Version 4, tested"));
    changed.goes(operation("rebase", "Move the note model\n"));
    expect(changed.now.draft.summary).toBe("Version 4, tested");
    const other = box(operation("rebase", "Version 4\n"), draft("Version 4"));
    other.goes(null, "/work/studio");
    expect(other.now.draft.summary).toBe("Version 4");
  });
});
