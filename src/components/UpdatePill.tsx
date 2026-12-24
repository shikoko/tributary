// The tab bar's Update button, for a new version of Tributary.
import type { Updates } from "../lib/updates";
import { DownloadIcon } from "./Icons";
import { t } from "../i18n";

/**
 * Once a new version is downloaded (or the download failed, to try again), or there's one for
 * the portable version to download: opens the update window.
 */
export function UpdatePill({ updates, onShow }: { updates: Updates; onShow: () => void }) {
  if (!updates.available || !(updates.ready || updates.available.portable || updates.error?.step === "download")) return null;
  return (
    <button
      className="update-pill"
      onClick={onShow}
      title={
        updates.ready
          ? t("app.tributaryVersionIsReadyRestartTo", { version: updates.available.version })
          : t("app.tributaryVersionIsAvailable", { version: updates.available.version })
      }
    >
      <DownloadIcon size={13} />
      <span className="button-label">{updates.waiting ? t("app.restarting") : updates.ready ? t("app.restartToUpdate") : t("app.update")}</span>
    </button>
  );
}
