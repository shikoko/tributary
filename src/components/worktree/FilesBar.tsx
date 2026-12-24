import { useEffect, useLayoutEffect, useRef } from "react";
import { DISCARD_KEY, moveKey, type FilesMode, type Side } from "../../lib/fileSelection";
import { t } from "../../i18n";
import { CloseIcon } from "../Icons";
import { Button } from "../ui/Button";

interface Props {
  side: Side;
  /** How many files. */
  count: number;
  onApply: (mode: FilesMode) => void;
  onStash: () => void;
  onLetGo: () => void;
  busy: boolean;
  /** Discarding goes back to the last commit, so there has to be one. */
  canDiscard: boolean;
}

/** Over the bottom of your changes while several files are selected: discard, stash, and stage or unstage them. */
export function FilesBar({ side, count, onApply, onStash, onLetGo, busy, canDiscard }: Props) {
  const files = t("count.file", { count });
  const bar = useRef<HTMLDivElement>(null);
  /** In one row if it all fits, else with the buttons under the count. */
  const fit = () => {
    const { current } = bar;
    if (!current) return;
    current.classList.remove("in-rows");
    current.classList.toggle("in-rows", current.scrollWidth > current.clientWidth);
  };
  useLayoutEffect(fit);
  useEffect(() => {
    const place = bar.current?.parentElement;
    if (!place || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(place);
    return () => observer.disconnect();
  }, []);
  /** A button's key, in its tooltip and on it. */
  const keyed = (action: string, letter: string) => {
    const key = letter.toUpperCase();
    return {
      props: { title: t("severalFiles.actionWithKey", { action, key }), "aria-keyshortcuts": key },
      cap: (
        <kbd aria-hidden>
          <span className="chip-text">{key}</span>
        </kbd>
      ),
    };
  };
  const discard = keyed(t("severalFiles.discardChangesToFiles", { files }), DISCARD_KEY);
  const move = keyed(side === "staged" ? t("severalFiles.unstageFiles", { files }) : t("severalFiles.stageFiles", { files }), moveKey(side));
  return (
    <div className="files-bar-place">
      <div ref={bar} className="line-bar files-bar" role="toolbar" aria-label={t("severalFiles.selectedFiles")}>
        <span className="files-bar-count" aria-live="polite">
          {files}
        </span>
        <Button kind="outline" onClick={() => onApply("discard")} disabled={busy || !canDiscard} {...discard.props}>
          {t("diffView.discard")}
          {discard.cap}
        </Button>
        <Button kind="outline" onClick={onStash} disabled={busy} title={t("severalFiles.stashFiles", { files })}>
          {t("severalFiles.stash")}
        </Button>
        <Button kind="primary" onClick={() => onApply("move")} disabled={busy} {...move.props}>
          {side === "staged" ? t("worktreeDetails.unstage") : t("worktreeDetails.stage")}
          {move.cap}
        </Button>
        <Button kind="icon" onClick={onLetGo} title={t("multiSelectPanel.clearTheSelectionEsc")} aria-label={t("multiSelectPanel.clearTheSelection")}>
          <CloseIcon size={13} />
        </Button>
      </div>
    </div>
  );
}
