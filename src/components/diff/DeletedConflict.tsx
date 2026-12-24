import { useRef } from "react";
import type { Action, ConflictedFile } from "../../api";
import { sideHasIt } from "../../lib/conflictedFiles";
import { SIDES } from "../../lib/conflicts";
import { TrashIcon } from "../Icons";
import { ConflictSideHead, KeyButton, useConflictCommits, useTakeSide } from "./ConflictSide";
import { SideChanges } from "./SideChanges";
import { t } from "../../i18n";

interface Props {
  repoPath: string;
  conflict: ConflictedFile;
  /** What the two sides are called, like "main" and "feature/sync". */
  mine: string;
  theirs: string;
  /** Changes when the repository reloads. */
  version: unknown;
  run: (action: Action) => void | Promise<unknown>;
}

/** What each side did, in a sentence. */
function headline(conflict: ConflictedFile, mine: string, theirs: string): string {
  switch (conflict.kind) {
    case "mineDeleted":
      return t("deletedConflict.youDeletedThisFileAndTheirsChangedIt", { theirs });
    case "theirsDeleted":
      return t("deletedConflict.youChangedThisFileAndTheirsDeletedIt", { theirs });
    case "onlyMine":
      return t("deletedConflict.onlySideHasThisFile", { side: mine });
    case "onlyTheirs":
      return t("deletedConflict.onlySideHasThisFile", { side: theirs });
    default:
      return t("deletedConflict.bothSidesDeletedThisFile");
  }
}

/**
 * A conflicted file that one side deleted and the other changed: what changed in it, beside
 * who deleted it, to keep the file or delete it.
 */
export function DeletedConflict({ repoPath, conflict, mine, theirs, version, run }: Props) {
  const view = useRef<HTMLDivElement>(null);
  const commits = useConflictCommits(repoPath, conflict.path);
  const { take, saving } = useTakeSide(view, conflict.path, run);
  return (
    <div className="conflict-whole" ref={view}>
      <div className="conflict-bar">
        <h3 className="conflict-headline">{headline(conflict, mine, theirs)}</h3>
      </div>
      <div className="conflict-whole-sides">
        {SIDES.map((side, index) => {
          const has = sideHasIt(conflict, side);
          return (
            <section key={side} className={`conflict-whole-side ${side}`}>
              <ConflictSideHead side={side} name={side === "mine" ? mine : theirs} commit={commits[side]}>
                <KeyButton label={has ? t("conflictList.keepTheFile") : t("conflictList.deleteIt")} keyName={String(index + 1)} disabled={saving} onClick={() => void take(side)} />
              </ConflictSideHead>
              {has ? (
                <SideChanges repoPath={repoPath} path={conflict.path} side={side} version={version} />
              ) : (
                <div className="conflict-deleted">
                  <TrashIcon size={18} />
                  <span>{t("deletedConflict.deletedHere")}</span>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
