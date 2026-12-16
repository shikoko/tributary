import { useState } from "react";
import type { BranchMove, CommitRow } from "../api";
import { shortId } from "../lib/format";
import { CommitRef } from "./ResetDialog";
import { Dialog } from "./Dialog";
import { TypeToConfirm } from "./Safety";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

interface Props {
  /** The local branch to move, which isn't checked out. */
  branch: string;
  target: CommitRow;
  /** The commit it's on now, when it's loaded (its id alone shows otherwise). */
  from: CommitRow | undefined;
  /** Push it there too. */
  push: boolean;
  /** What moving it does, asked of git. */
  check: BranchMove;
  /** The branch is protected: its name must be typed to go ahead. */
  protectedBranch: boolean;
  onCancel: () => void;
  /** Go ahead: the dialog closes, and the move runs (with a progress bar when it pushes). */
  onMove: () => void;
}

/**
 * Asks before moving a branch that isn't checked out to another commit, when that leaves
 * commits on no branch, its push takes commits off the remote branch, or it's protected.
 */
export function MoveBranchDialog({ branch, target, from, push, check, protectedBranch, onCancel, onMove }: Props) {
  const [typed, setTyped] = useState("");
  const confirmed = !protectedBranch || typed.trim() === branch;
  const remote = push ? check.push : null;
  // Commits that go for good, unless Undo puts them back.
  const losing = check.left > 0 || (remote?.replaced ?? 0) > 0;
  const was = from ? <CommitRef commit={from} /> : <code>{shortId(check.from)}</code>;

  return (
    <Dialog
      title={t("moveBranchDialog.moveBranch", { branch })}
      onCancel={onCancel}
      buttons={
        <>
          <Button kind="secondary" onClick={onCancel} autoFocus={!protectedBranch}>
            {t("common.cancel")}
          </Button>
          <Button kind={losing ? "danger" : "primary"} onClick={onMove} disabled={!confirmed}>
            {remote ? t("moveBranchDialog.moveAndPush") : t("moveBranchDialog.moveBranch2", { branch })}
          </Button>
        </>
      }
    >
      <p>
        {remote
          ? tx("moveBranchDialog.branchWillPointToTargetAndBePushed", { branch: <strong>{branch}</strong>, target: <CommitRef commit={target} />, from: was, remote: <strong>{remote.remote}</strong> })
          : tx("moveBranchDialog.branchWillPointToTarget", { branch: <strong>{branch}</strong>, target: <CommitRef commit={target} />, from: was })}
      </p>
      <ul className="dialog-consequences">
        {check.left > 0 && <li className="danger">{t("moveBranchDialog.commitsWillBeOnNoBranch", { count: check.left })}</li>}
        {remote && remote.replaced > 0 && (
          <li className="danger">{t("moveBranchDialog.theForcePushTakesCommitsOff", { commits: t("count.commit", { count: remote.replaced }), name: remote.name })}</li>
        )}
        {!push && check.push && <li>{t("moveBranchDialog.nameStaysUntilYouPush", { name: check.push.name, branch })}</li>}
        <li>{t("moveBranchDialog.yourFilesDontChange", { branch })}</li>
      </ul>
      {protectedBranch && <TypeToConfirm name={branch} value={typed} onChange={setTyped} />}
    </Dialog>
  );
}
