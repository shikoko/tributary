import { useContext } from "react";
import type { CommitRow } from "../../api";
import { BisectMarksContext, type BisectMark } from "../../lib/bisect";
import { EditingMarksContext } from "../../lib/editingMarks";
import { PickedContext } from "../../lib/picked";
import { PencilIcon } from "../Icons";
import { HintsInCardContext, useHint } from "../hints";
import { t } from "../../i18n";

const BISECT_TITLES: Record<BisectMark, string> = {
  good: t("listRow.markedGoodWhileBisectingItWorks"),
  bad: t("listRow.markedBadWhileBisectingItsBroken"),
  skipped: t("listRow.skippedWhileBisecting"),
  found: t("listRow.theFirstBadCommitFoundBy"),
};

/** The uncommitted changes' message, on their row: the one of the commit being edited, when one is. */
export function WorktreeMessage() {
  const { editing } = useContext(EditingMarksContext);
  // With the hover card on, it says what this would (see hints.ts).
  const inCard = useContext(HintsInCardContext);
  const hint = useHint();
  if (!editing) return <span className="summary wip">{t("listRow.uncommittedChanges")}</span>;
  const summary = editing.message.split("\n")[0];
  return (
    <>
      <span className="summary wip" title={inCard ? undefined : summary}>
        {summary || t("listRow.noMessage")}
      </span>
      <span className="edit-tag editing" {...hint(t("listRow.theCommitBeingEditedItsChanges"))}>
        <PencilIcon size={11} />
        <span className="chip-text">{t("listRow.editing")}</span>
      </span>
    </>
  );
}

/** A commit's message on its row, with what's said about it: how a bisect marked it, a copy elsewhere, an edit. */
export function CommitMessage({ commit }: { commit: CommitRow }) {
  const bisectMark = useContext(BisectMarksContext).get(commit.id);
  // A commit's contents being edited: it's shown as it was, and the commits after it are made
  // again when it's saved.
  const editMark = useContext(EditingMarksContext).byId.get(commit.id);
  // Listed among the commits a branch is missing (from Compare), but it has a copy already.
  const picked = useContext(PickedContext);
  const pickedOnto = picked?.ids.has(commit.id) ? picked.onto : null;
  const inCard = useContext(HintsInCardContext);
  const hint = useHint();
  return (
    <>
      {bisectMark && (
        <span className={`bisect-tag ${bisectMark}`} {...hint(BISECT_TITLES[bisectMark])}>
          {bisectMark === "found" ? t("listRow.firstBad") : bisectMark}
        </span>
      )}
      <span
        className={`summary${commit.kind === "stash" ? " stash" : commit.parents.length > 1 ? " merge" : ""}`}
        title={inCard ? undefined : commit.summary}
      >
        {commit.summary || t("listRow.noMessage")}
      </span>
      {pickedOnto && (
        <span className="edit-tag picked" {...hint(t("listRow.branchHasACherryPickedCopy", { branch: pickedOnto }))}>
          <span className="chip-text">{t("listRow.inBranch", { branch: pickedOnto })}</span>
        </span>
      )}
      {editMark && (
        <span
          className="edit-tag"
          {...hint(
            editMark === "asItWas"
              ? t("listRow.theCommitBeingEditedAsIt")
              : t("listRow.madeAgainOnTopOfThe"),
          )}
        >
          <span className="chip-text">{editMark === "asItWas" ? t("listRow.asItWas") : t("listRow.madeAgain")}</span>
        </span>
      )}
    </>
  );
}
