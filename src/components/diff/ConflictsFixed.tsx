import { useEffect, useRef } from "react";
import type { Operation } from "../../api";
import { useCloseOnEscape } from "../../lib/overlays";
import { CheckIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import { CloseDiff } from "./CloseDiff";

interface Props {
  /** How many files had conflicts. */
  count: number;
  kind: Operation["kind"];
  busy: boolean;
  /** Commit the merge, or continue the rebase. */
  onCarryOn: () => void;
  /** Go through the changes it came to; null when there are none. */
  onLookOver: (() => void) | null;
  onClose: () => void;
}

/** Where the last conflicted file was, once they're all fixed: what's next. */
export function ConflictsFixed({ count, kind, busy, onCarryOn, onLookOver, onClose }: Props) {
  const view = useRef<HTMLElement>(null);
  useCloseOnEscape(onClose, view);
  // What had the focus went with the last file: the keyboard goes on from here, unless it's
  // being used elsewhere (the file was fixed in a merge tool, while writing the message).
  useEffect(() => {
    if (document.activeElement === document.body) view.current?.focus({ preventScroll: true });
  }, []);
  const merge = kind === "merge";
  const next = onLookOver
    ? t(merge ? "conflictsFixed.lookOverOrCommitTheMerge" : "conflictsFixed.lookOverOrContinue")
    : t(merge ? "conflictsFixed.youCanCommitTheMerge" : "conflictsFixed.youCanContinue");
  return (
    <section ref={view} className="diff-view conflicts-fixed" aria-labelledby="conflicts-fixed-title" tabIndex={-1}>
      <header className="diff-header">
        <CloseDiff onClose={onClose} />
      </header>
      <div className="conflicts-fixed-body">
        <span className="conflicts-fixed-tick">
          <CheckIcon size={22} />
        </span>
        <h2 id="conflicts-fixed-title">{count === 2 ? t("conflictsFixed.bothFilesAreFixed") : t("conflictsFixed.allFilesAreFixed", { count })}</h2>
        <p>{next}</p>
        <div className="conflicts-fixed-buttons">
          {onLookOver && (
            <Button kind="secondary" onClick={onLookOver}>
              {t("conflictsFixed.lookOverTheChanges")}
            </Button>
          )}
          <Button kind="primary" onClick={onCarryOn} disabled={busy}>
            {merge ? t("operationBar.commitMerge") : t("operationBar.continue")}
          </Button>
        </div>
      </div>
    </section>
  );
}
