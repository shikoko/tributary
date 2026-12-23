import { useEffect, useState } from "react";
import type { Comparison, FileChange } from "../api";
import type { Comparing } from "../app/useComparison";
import { ActorNames, useActorNames } from "../lib/actorNames";
import { FileSizesShown, useFileSizes } from "../lib/fileSizes";
import { shortId } from "../lib/format";
import { ComparedFiles } from "./ComparedFiles";
import { FilesTotal } from "./FileSizes";
import { FilesLayoutSwitch } from "./FilesLayoutSwitch";
import { CloseIcon, CompareIcon } from "./Icons";
import { Loader } from "./Loader";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";
import { SwitchHighlight } from "./SwitchHighlight";

interface Props {
  comparing: Comparing;
  /** Show a file's change between the two. */
  onOpenFile: (file: FileChange) => void;
  isShown: (path: string) => boolean;
  /** Go to a commit, if it's loaded. */
  onSelect: (id: string) => void;
  hasCommit: (id: string) => boolean;
  /** List the commits `to` has that `from` doesn't in the history, on their own, or stop. */
  history: { showing: boolean; onShow: () => void; onClose: () => void };
}

/**
 * Two commits or branches compared, in the details panel: how many commits each has that
 * the other doesn't, and the files that differ, since they split (what one adds, like a
 * pull request) or directly.
 */
export function ComparePanel({ comparing, onOpenFile, isShown, onSelect, hasCommit, history }: Props) {
  const { request, comparison, error, close } = comparing;
  // Unreal actors among the files, named as they are in the editor.
  const actors = useActorNames(comparing.repoPath, request?.to.id ?? null, comparison?.base ?? request?.from.id ?? null, request ? comparison?.files : undefined);
  const sizes = useFileSizes(comparing.repoPath, request && comparison?.base ? { kind: "range", from: comparison.base, to: request.to.id } : null, comparison?.files);
  const [query, setQuery] = useState("");

  // Esc closes the comparison: after a file's changes, menus and dialogs over it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const typing = (event.target as HTMLElement | null)?.closest?.("textarea, select, input, [contenteditable]");
      if (typing || document.querySelector('.diff-view, [role="menu"], [role="dialog"], [aria-modal="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  if (!request) return null;
  const { from, to, split } = request;
  return (
    <ActorNames.Provider value={actors}>
      <aside className="details compare-panel" aria-label={t("comparePanel.tolabelComparedWithFromlabel", { toLabel: to.label, fromLabel: from.label })}>
        <header className="details-header">
          <span className="details-label">{t("comparePanel.compare")}</span>
          <span className="spacer" />
          <Button kind="icon" onClick={comparing.close} title={t("common.closeEsc")} aria-label={t("comparePanel.closeTheComparison")}>
            <CloseIcon />
          </Button>
        </header>
        <div className="details-scroll">
          <div className="compare-sides">
            <span className="compare-side mono" title={from.id}>
              {from.label}
            </span>
            <Button kind="icon" className="compare-swap" onClick={comparing.swap} title={t("comparePanel.swapThem")} aria-label={t("comparePanel.swapTheTwoSides")}>
              <CompareIcon size={14} />
            </Button>
            <span className="compare-side mono to" title={to.id}>
              {to.label}
            </span>
          </div>
          <div className="diff-switch compare-how" role="group" aria-label={t("comparePanel.compare")}>
            <SwitchHighlight on={split} />
            <button className={split ? "selected" : undefined} aria-pressed={split} onClick={() => comparing.setSplit(true)} title={t("comparePanel.whatTolabelChangedSinceTheTwo", { toLabel: to.label })}>
              <span className="button-label">{t("comparePanel.sinceTheySplit")}</span>
            </button>
            <button className={!split ? "selected" : undefined} aria-pressed={!split} onClick={() => comparing.setSplit(false)} title={t("comparePanel.everythingThatsDifferentBetweenFromlabel", { fromLabel: from.label, toLabel: to.label })}>
              <span className="button-label">{t("comparePanel.directly")}</span>
            </button>
          </div>
          {comparison && <Facts comparison={comparison} from={from.label} to={to.label} split={split} onSelect={onSelect} hasCommit={hasCommit} history={history} />}
          <section className="files">
            <div className="compare-files-head">
              <h3>{comparison ? t("count.differentFile", { count: comparison.files.length }) : t("comparePanel.differentFiles")}</h3>
              {comparison && sizes && <span className="details-section-note"><FilesTotal files={comparison.files} sizes={sizes} alone /></span>}
              {comparison && comparison.files.length > 1 && <FilesLayoutSwitch />}
            </div>
            {error ? (
              <div className="details-error">{error}</div>
            ) : !comparison ? (
              <Loader size={48} title={t("comparePanel.comparingThem")} />
            ) : comparison.files.length === 0 ? (
              <div className="muted">{split ? t("comparePanel.tolabelHasntChangedAnyFilesSince", { toLabel: to.label }) : t("comparePanel.theFilesAreTheSameIn")}</div>
            ) : (
              <FileSizesShown.Provider value={sizes}>
                <ComparedFiles key={comparing.key} files={comparison.files} actors={actors} query={query} onQuery={setQuery} onOpenFile={onOpenFile} isShown={isShown} />
              </FileSizesShown.Provider>
            )}
          </section>
        </div>
      </aside>
    </ActorNames.Provider>
  );
}

function Facts({ comparison, from, to, split, onSelect, hasCommit, history }: { comparison: Comparison; from: string; to: string; split: boolean; onSelect: (id: string) => void; hasCommit: (id: string) => boolean; history: Props["history"] }) {
  const { onlyFrom, onlyTo, splitAt } = comparison;
  const commits = t("count.commit", { count: onlyTo });
  return (
    <div className="compare-facts">
      <p>
        {tx("comparePanel.toHasCommitsThatFromDoesnt", { to: <strong>{to}</strong>, commits: t("count.commit", { count: onlyTo }), from: <strong>{from}</strong>, value: onlyFrom > 0 ? (
          <>
            {tx("comparePanel.andFromHasCommitsThatTo", { from: <strong>{from}</strong>, commits: t("count.commit", { count: onlyFrom }), to: <strong>{to}</strong> })}
          </>
        ) : (
          "."
        ) })}
      </p>
      {onlyTo > 0 && (
        <Button
          kind="outline"
          size="small"
          className={`compare-history${history.showing ? " pressed" : ""}`}
          aria-pressed={history.showing}
          onClick={history.showing ? history.onClose : history.onShow}
          title={history.showing ? t("comparePanel.showTheWholeHistoryAgain") : t("comparePanel.listOnlyTheseCommitsInThe", { from })}
        >
          {history.showing ? t("comparePanel.showingThemInTheHistory", { to, commits }) : t("comparePanel.showTheCommitsInTheHistory", { to, commits })}
        </Button>
      )}
      {splitAt ? (
        <p className="muted">
          {tx(split ? "comparePanel.theySplitAtCommitTheFiles" : "comparePanel.theySplitAtCommit", {
            commit: (
              <button className="sha-link" onClick={() => onSelect(splitAt)} disabled={!hasCommit(splitAt)} title={hasCommit(splitAt) ? t("comparePanel.goToThatCommit") : t("comparePanel.notLoaded")}>
                <span className="button-label">{shortId(splitAt)}</span>
              </button>
            ),
            to,
          })}
        </p>
      ) : (
        <p className="muted">{t("comparePanel.theyDontShareAnyHistory")}</p>
      )}
    </div>
  );
}
