import { t } from "../i18n";
import { CloseIcon, InfoIcon } from "./Icons";
import { Button } from "./ui/Button";

interface Props {
  /** Show Diagnostics, with the way to the saved problem reports. */
  onDiagnostics: () => void;
  onClose: () => void;
}

/** Says that the window went empty and was loaded again. */
export function LoadedAgainBar({ onDiagnostics, onClose }: Props) {
  return (
    <div className="loaded-again-bar" role="status">
      <InfoIcon size={15} />
      <span>
        <strong>{t("loadedAgainBar.theWindowWasLoadedAgain")}</strong> {t("loadedAgainBar.yourRepositoriesArentAffected")}
      </span>
      <Button kind="outline" size="small" onClick={onDiagnostics}>
        {t("app.diagnostics")}
      </Button>
      <Button kind="icon" onClick={onClose} aria-label={t("common.dismiss")} title={t("common.dismiss")}>
        <CloseIcon size={14} />
      </Button>
    </div>
  );
}
