import { useStoredState } from "../../lib/settings";
import { SwitchHighlight } from "../SwitchHighlight";
import { t } from "../../i18n";

/** How two pictures are compared. */
export type ImageMode = "side" | "swipe" | "onion" | "pixels";

const MODES: { mode: ImageMode; label: string; title: string }[] = [
  { mode: "side", label: t("diffImages.sideBySide"), title: t("diffImages.beforeAndAfterNextToEach") },
  { mode: "swipe", label: t("diffImages.swipe"), title: t("diffImages.oneOverTheOtherDragAcross") },
  { mode: "onion", label: t("diffImages.onionSkin"), title: t("diffImages.afterLaidOverBeforeSeeThrough") },
  { mode: "pixels", label: t("diffImages.changedPixels"), title: t("diffImages.thePixelsThatChangedHighlightedOver") },
];

/** The same for the two sides of a conflict, which are to choose between. */
const CONFLICT_MODES: typeof MODES = [
  { mode: "side", label: t("diffImages.sideBySide"), title: t("diffImages.mineAndTheirsNextToEach") },
  { mode: "swipe", label: t("diffImages.swipe"), title: t("diffImages.oneOverTheOtherFromMineToTheirs") },
  { mode: "pixels", label: t("diffImages.changedPixels"), title: t("diffImages.thePixelsThatDifferHighlightedOver") },
];

/** The way pictures were compared last, for the next ones too. */
export function useImageMode(conflict = false): [ImageMode, (mode: ImageMode) => void] {
  const [stored, setMode] = useStoredState<ImageMode>("diff.imageMode", "side");
  const modes = conflict ? CONFLICT_MODES : MODES;
  return [modes.some(({ mode }) => mode === stored) ? stored : "side", setMode];
}

/** The ways to compare two pictures, to pick one. */
export function ImageModeSwitch({ mode, onMode, conflict = false }: { mode: ImageMode; onMode: (mode: ImageMode) => void; conflict?: boolean }) {
  return (
    <div className="diff-switch diff-image-modes" role="group" aria-label={t("diffImages.compareThePictures")}>
      <SwitchHighlight on={mode} />
      {(conflict ? CONFLICT_MODES : MODES).map(({ mode: each, label, title }) => (
        <button key={each} className={mode === each ? "selected" : undefined} aria-pressed={mode === each} onClick={() => onMode(each)} title={title}>
          <span className="button-label">{label}</span>
        </button>
      ))}
    </div>
  );
}
