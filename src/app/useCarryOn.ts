import { useEffect, useRef } from "react";
import type { Action, RepoSnapshot } from "../api";
import { EMPTY_DRAFT, type CommitDraft } from "../components/worktree/CommitBox";
import type { Draft } from "./useDraft";

const messageOf = (draft: CommitDraft) => [draft.summary.trim(), draft.description.trim()].filter(Boolean).join("\n\n");

/** The message git prepared, as the commit box fills it in: its first line, and the rest. */
function asDraft(message: string | null | undefined): CommitDraft {
  if (!message) return EMPTY_DRAFT;
  const [summary, ...rest] = message.split("\n");
  return { summary, description: rest.join("\n").trim(), amend: false };
}

/**
 * What carries on with a merge, rebase, cherry-pick or revert that stopped. A merge is
 * committed with the message in the commit box, when that was changed from the one git wrote.
 */
export function carryOnAction(operation: RepoSnapshot["operation"], draft: CommitDraft): Action {
  const changed = draft.summary.trim() !== "" && messageOf(draft) !== messageOf(asDraft(operation?.message));
  return operation?.kind === "merge" && changed ? { kind: "commit", message: messageOf(draft), amend: false } : { kind: "continueOperation" };
}

/**
 * Carries on with what stopped. The commit box follows it: the message git prepared for one
 * commit makes way for the next one's, or for none once it's over, unless you changed it.
 */
export function useCarryOn(snapshot: RepoSnapshot, draft: Draft, act: (action: Action) => Promise<boolean>) {
  const { path, operation } = snapshot;
  const message = operation?.message ?? null;
  const last = useRef({ path, message });
  useEffect(() => {
    const was = last.current;
    last.current = { path, message };
    if (was.path !== path || was.message === message || !was.message) return;
    if (messageOf(draft.draft) === messageOf(asDraft(was.message))) draft.setDraft(asDraft(message));
  }, [path, message, draft]);
  return async () => {
    const action = carryOnAction(operation, draft.draft);
    if ((await act(action)) && action.kind === "commit") draft.setDraft(EMPTY_DRAFT);
  };
}
