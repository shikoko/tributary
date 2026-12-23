import { useContext, useMemo } from "react";
import type { BranchTip } from "../api";
import { deleteLabel, keptNames, rowsOf, tipsOf, warningsFor } from "../lib/prune";
import { PullRequestsContext } from "../lib/pullRequests";
import { Dialog } from "./Dialog";
import { IntoPicker } from "./prune/IntoPicker";
import { PruneTable } from "./prune/PruneTable";
import { usePruneList } from "./prune/usePruneList";
import { Button } from "./ui/Button";
import { t } from "../i18n";

interface Props {
  repoPath: string;
  /** Fetch first (which prunes deleted remote branches), so what the remote has is up to date. */
  fetchFirst: boolean;
  /** The branch they were merged into, to start with: the main branch when there's none. */
  into?: string;
  remotes: string[];
  /** Full names of the refs pinned in the sidebar: never offered. */
  pinned: string[];
  /** Protected branch names: never offered. */
  protectedNames: string[];
  onCancel: () => void;
  onDelete: (branches: BranchTip[]) => void;
}

/** How long without a commit makes a branch old, to choose from: off, or months. */
const IDLE_MONTHS = [0, 3, 6, 12];

/**
 * Clean up branches, here and on the remote: those merged into a branch you choose, those
 * whose remote branch was deleted (usually merged pull requests), and if you ask, old ones
 * nobody has committed to for months. What's merged is ticked here; on the remote, where it's
 * deleted for everyone, nothing is until you tick it.
 */
export function PruneDialog({ repoPath, fetchFirst, into, remotes, pinned, protectedNames, onCancel, onDelete }: Props) {
  const list = usePruneList({ repoPath, fetchFirst, startWith: into ?? null });
  const { info, ticks } = list;
  const requests = useContext(PullRequestsContext);
  const kept = useMemo(() => keptNames(protectedNames, pinned, remotes), [protectedNames, pinned, remotes]);
  const rows = useMemo(() => (info ? rowsOf(info, kept, (name) => requests?.find(`${info.remote}/${name}`, false, [])) : []), [info, kept, requests]);
  const tips = tipsOf(rows, ticks, info?.remote ?? null);

  const choices = (
    <div className="prune-bar">
      <span className="prune-into">
        {t("pruneDialog.mergedInto")}
        <IntoPicker repoPath={repoPath} into={list.into} choices={info?.choices ?? []} kept={kept} onPick={list.chooseInto} />
      </span>
      <label className="prune-idle">
        {t("pruneDialog.alsoOldBranchesWithNoCommits")}
        <select className="settings-select" value={list.idleMonths} onChange={(event) => list.chooseIdle(Number(event.target.value))}>
          {IDLE_MONTHS.map((months) => (
            <option key={months} value={months}>
              {months === 0 ? t("pruneDialog.notOffered") : months === 12 ? t("pruneDialog.aYear") : t("pruneDialog.monthsMonths", { months })}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  const nothing = () => {
    if (!info || info.into === null) return t("pruneDialog.chooseABranchToSee");
    return list.idleMonths > 0 ? t("pruneDialog.nothingMergedGoneOrOld", { base: info.into }) : t("pruneDialog.nothingMergedOrGone", { base: info.into });
  };

  return (
    <Dialog
      title={t("pruneDialog.pruneBranches")}
      wide
      className="prune-dialog"
      error={list.error}
      onCancel={onCancel}
      buttons={
        <>
          <Button kind="secondary" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button kind="danger" disabled={tips.length === 0 || list.busy} onClick={() => onDelete(tips)}>
            {deleteLabel(tips, info?.remote ?? null)}
          </Button>
        </>
      }
    >
      {list.stage !== "ready" ? (
        <p className="hint">{list.stage === "fetching" ? t("pruneDialog.fetchingToSeeWhichBranchesAre") : t("pruneDialog.lookingAtYourBranches")}</p>
      ) : (
        info && (
          <>
            {choices}
            {rows.length > 0 ? <PruneTable rows={rows} against={info} ticks={ticks} onTicks={list.setTicks} /> : <p className="prune-nothing">{nothing()}</p>}
            {list.offline && <p className="dialog-note-line">{t("pruneDialog.couldntReachTheRemoteSoThis")}</p>}
            {info.into !== null && info.remote !== null && !info.shared && (
              <p className="dialog-note-line">{t("pruneDialog.baseIsntOnRemote", { base: info.into, remote: info.remote })}</p>
            )}
            {warningsFor(rows, ticks, info).map((warning) => (
              <div key={warning} className="dialog-warning">
                {warning}
              </div>
            ))}
            <p className="hint prune-hint">
              {info.remote === null ? t("pruneDialog.neverListedUndo") : t("pruneDialog.neverListedUndoOnRemote", { remote: info.remote })}
            </p>
          </>
        )
      )}
    </Dialog>
  );
}
