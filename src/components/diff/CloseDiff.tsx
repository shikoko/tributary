import { useId } from "react";
import { CloseIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";

/** The key as it's written on keyboards, in every language. */
const ESC = "Esc";

/**
 * What closes the view of a file, at the end of its header: set apart from the view's icons,
 * with its key, so it's clear how to leave. It's named for what it does, then the key it shows
 * ("Close the changes Esc"): speech control finds a button by the words on it.
 */
export function CloseDiff({ onClose }: { onClose: () => void }) {
  const id = useId();
  return (
    <Button kind="outline" className="tool-button diff-close" onClick={onClose} title={t("common.closeEsc")} aria-labelledby={`${id}-name ${id}-key`}>
      <span id={`${id}-name`} hidden>
        {t("diffView.closeTheChanges")}
      </span>
      <kbd id={`${id}-key`} className="diff-close-key">
        <span className="diff-close-key-label">{ESC}</span>
      </kbd>
      <CloseIcon />
    </Button>
  );
}
