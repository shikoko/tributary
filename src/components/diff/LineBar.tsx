import type { LineMode } from "../../api";
import { shortcutLabel } from "../../app/appCommand";
import { t } from "../../i18n";
import { LINE_KEYS, linesLabel } from "../../lib/lineSelection";
import { CloseIcon } from "../Icons";
import { Button } from "../ui/Button";

interface Props {
  /** Your unstaged changes can be staged or discarded; staged ones unstaged. */
  side: "staged" | "unstaged";
  /** How many lines. */
  count: number;
  /** Chosen by their numbers, or by selecting their text. */
  by: "numbers" | "text";
  onApply: (mode: LineMode) => void;
  onLetGo: () => void;
  /** Applying lines is waiting for git. */
  busy: boolean;
}

/** Over the bottom of a file's changes: stage, unstage or discard the chosen lines, each with its key. */
export function LineBar({ side, count, by, onApply, onLetGo, busy }: Props) {
  const lines = linesLabel(count);
  /** A button for `mode`, with its key on it, and what it does with Shift in its tooltip. */
  const button = (mode: LineMode, words: string, title: (keys: { key: string; all: string }) => string) => {
    const key = LINE_KEYS[mode].toUpperCase();
    return (
      <Button kind={mode === "discard" ? "outline" : "primary"} disabled={busy} onClick={() => onApply(mode)} title={title({ key, all: shortcutLabel(`Shift+${key}`) })} aria-keyshortcuts={key}>
        {words}
        <kbd aria-hidden>
          <span className="chip-text">{key}</span>
        </kbd>
      </Button>
    );
  };
  return (
    // A press on it leaves the selected text selected.
    <div className="line-bar" role="toolbar" aria-label={t("diffView.chosenLines")} onMouseDown={(event) => event.preventDefault()}>
      <span>{by === "text" ? t("diffView.lineslabelSelected", { linesLabel: lines }) : t("diffView.lineslabelChosen", { linesLabel: lines })}</span>
      {side === "unstaged" ? (
        <>
          {button("discard", t("diffView.discard"), (keys) => t("diffView.undoThemInTheFileKeys", keys))}
          {button("stage", t("diffView.stageLineslabel", { linesLabel: lines }), (keys) => t("diffView.stageThemKeys", keys))}
        </>
      ) : (
        button("unstage", t("diffView.unstageLineslabel", { linesLabel: lines }), (keys) => t("diffView.unstageThemKeys", keys))
      )}
      <Button kind="icon" onClick={onLetGo} title={t("diffView.letGoOfThemEsc")} aria-label={t("diffView.letGoOfTheChosenLines")}>
        <CloseIcon size={13} />
      </Button>
    </div>
  );
}
