import { ChevronDownIcon, ChevronUpIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import type { Side } from "../../lib/conflicts";

/** With more conflicts than this, there's no room for a dot each. */
const MOST_DOTS = 12;

interface Props {
  /** Which conflicts are fixed, in order. */
  fixed: boolean[];
  /** The one being worked on, from 0; null once they're all fixed. */
  current: number | null;
  mine: string;
  theirs: string;
  onStep: (delta: 1 | -1) => void;
  /** Take a side for the conflicts that are left, or for all of them once none are. */
  onRest: (side: Side) => void;
  /** The button that saves the file. */
  children: React.ReactNode;
}

/** Over a file's conflicts: where you are among them, the way to the others, and saving. */
export function ConflictBar({ fixed, current, mine, theirs, onStep, onRest, children }: Props) {
  const count = fixed.length;
  const left = fixed.filter((done) => !done).length;
  const several = count > 1;
  return (
    <div className="conflict-bar">
      {several && (
        <div className="diff-steps">
          <Button kind="icon" onClick={() => onStep(-1)} disabled={current === 0} title={t("conflictEditor.previousConflictAltUp")} aria-label={t("conflictEditor.previousConflict")}>
            <ChevronUpIcon size={14} />
          </Button>
          <Button kind="icon" onClick={() => onStep(1)} disabled={current === count - 1} title={t("conflictEditor.nextConflictAltDown")} aria-label={t("conflictEditor.nextConflict")}>
            <ChevronDownIcon size={14} />
          </Button>
        </div>
      )}
      <strong className="conflict-at">
        {current === null
          ? count === 2
            ? t("conflictEditor.bothFixed")
            : t("conflictEditor.allFixed", { count })
          : several
            ? t("conflictEditor.conflictNumberOfCount", { number: current + 1, count })
            : t("count.conflict", { count })}
      </strong>
      {several && count <= MOST_DOTS && (
        <span className="conflict-dots" aria-hidden="true">
          {fixed.map((done, index) => (
            <i key={index} className={`${done ? "done" : ""}${index === current ? " now" : ""}`} />
          ))}
        </span>
      )}
      {several && left > 0 && <span className="conflict-left">{t("conflictEditor.countLeft", { count: left })}</span>}
      {several && (
        <>
          <Button kind="link" onClick={() => onRest("mine")} title={left > 0 ? t("conflictEditor.keepMineSSideOfTheRest", { mine }) : t("conflictEditor.keepMineSSideOfEvery", { mine })}>
            {t("conflictEditor.allMine")}
          </Button>
          <Button kind="link" onClick={() => onRest("theirs")} title={left > 0 ? t("conflictEditor.takeTheirsSSideOfTheRest", { theirs }) : t("conflictEditor.takeTheirsSSideOfEvery", { theirs })}>
            {t("conflictEditor.allTheirs")}
          </Button>
        </>
      )}
      <span className="spacer" />
      {children}
    </div>
  );
}
