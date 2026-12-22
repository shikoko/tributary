import type { Operation, OperationProgress } from "../api";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

interface Props {
  operation: Operation;
  branch: string;
  /** How many files had conflicts, and how many of them are still to fix. */
  conflicts: { total: number; left: number };
  /** What the two sides are called, like "main" and "feat/x". */
  sides: { mine: string; theirs: string };
  busy: boolean;
  onContinue: () => void;
  onSkip: () => void;
  onAbort: () => void;
  /** Open the first file to fix; null while one is open already. */
  onFix: (() => void) | null;
}

const NAMES = { merge: t("operationBar.merge"), rebase: t("operationBar.rebase"), cherryPick: t("operationBar.cherryPick"), revert: t("operationBar.revert"), applyPatches: t("operationBar.patches"), other: t("operationBar.operation") };

/** More commits than this aren't drawn one by one. */
const MOST_STEPS = 12;

/** What's going on, like "Merging feature/x into main." */
function title({ operation, branch, sides }: Pick<Props, "operation" | "branch" | "sides">) {
  const mine = <strong>{sides.mine}</strong>;
  const theirs = <strong>{sides.theirs}</strong>;
  const on = { branch: <strong>{branch}</strong> };
  switch (operation.kind) {
    case "merge":
      return tx("operationBar.mergingTheirsIntoMine", { mine, theirs });
    case "rebase":
      return tx("operationBar.rebasingMineOntoTheirs", { mine: on.branch, theirs });
    case "cherryPick":
      return tx("operationBar.cherryPickInProgressOnBranch", on);
    case "revert":
      return tx("operationBar.revertInProgressOnBranch", on);
    default:
      return tx("operationBar.applyingPatchesOnBranch", on);
  }
}

/** Which commit a rebase stopped at (or which patch), and how many there are. */
function Step({ progress, patches }: { progress: OperationProgress; patches: boolean }) {
  const { step, total } = progress;
  const values = { step, total, summary: progress.summary ?? "" };
  const which = progress.summary ? t(patches ? "operationBar.patchStepOfTotalSummary" : "operationBar.commitStepOfTotalSummary", values) : t(patches ? "operationBar.patchStepOfTotal" : "operationBar.commitStepOfTotal", values);
  return (
    <>
      {total > 1 && total <= MOST_STEPS && (
        <span className="operation-steps" aria-hidden="true">
          {Array.from({ length: total }, (_, index) => (
            <i key={index} className={index + 1 < step ? "done" : index + 1 === step ? "now" : undefined} />
          ))}
        </span>
      )}{" "}
      <span className="operation-step">{which}</span>
    </>
  );
}

/** Shown while a merge, rebase, cherry-pick or revert waits for its conflicts to be fixed. */
export function OperationBar({ operation, branch, conflicts, sides, busy, onContinue, onSkip, onAbort, onFix }: Props) {
  const name = NAMES[operation.kind];
  // Stopped for a commit's contents to be edited: it's saved from the commit box.
  if (operation.editing) {
    return (
      <div className="operation-bar editing" role="status">
        <span className="operation-text">
          {tx("operationBar.partChangeItsFilesThenSave", { part: <span className="operation-title">
            {tx("operationBar.editingACommitOfBranch", { branch: <strong>{branch}</strong> })}
          </span> })}
        </span>
        <span className="operation-buttons">
          <button className="danger-outline-button" onClick={onAbort} disabled={busy} title={t("operationBar.putTheCommitBackAsIt")}>
            <span className="button-label">{t("operationBar.stopEditing")}</span>
          </button>
        </span>
      </div>
    );
  }
  if (operation.kind === "other") {
    return (
      <div className="operation-bar" role="status">
        <span>{t("operationBar.aGitOperationIsInProgress")}</span>
      </div>
    );
  }
  const { total, left } = conflicts;
  const fixed =
    total === 0
      ? t(operation.kind === "merge" ? "operationBar.noConflictsLeftCommitWhenYoure" : "operationBar.noConflictsLeftContinueWhenYoure")
      : left === 0
        ? total === 2
          ? t("operationBar.bothFilesAreFixed")
          : t("operationBar.allFilesAreFixed", { count: total })
        : t("operationBar.fixedOfFilesFixed", { fixed: total - left, count: total });
  return (
    <div className="operation-bar" role="status">
      <span className="operation-text">
        <span className="operation-title">{title({ operation, branch, sides })}</span>{" "}
        {operation.progress && <Step progress={operation.progress} patches={operation.kind === "applyPatches"} />}{" "}
        {/* The list counts the files too: beside the commit it's on, only that they're all fixed. */}
        {operation.progress && left === 0 && <span aria-hidden="true">· </span>}
        {(!operation.progress || left === 0) && <span>{fixed}</span>}
      </span>
      <span className="operation-buttons">
        {left === 0 ? (
          <Button kind="primary" onClick={onContinue} disabled={busy}>
            {operation.kind === "merge" ? t("operationBar.commitMerge") : t("operationBar.continue")}
          </Button>
        ) : (
          onFix && (
            <Button kind="primary" onClick={onFix}>
              {t("operationBar.fixConflicts")}
            </Button>
          )
        )}
        {operation.kind !== "merge" && (
          <Button kind="secondary" onClick={onSkip} disabled={busy} title={operation.kind === "applyPatches" ? t("operationBar.leaveOutThisPatch") : t("operationBar.leaveOutThisCommit")}>
            {operation.kind === "applyPatches" ? t("operationBar.skipPatch") : t("operationBar.skipCommit")}
          </Button>
        )}
        <button className="danger-outline-button" onClick={onAbort} disabled={busy}>
          <span className="button-label">{operation.kind === "applyPatches" ? t("operationBar.stopApplying") : t("operationBar.abortName", { name })}</span>
        </button>
      </span>
    </div>
  );
}
