// Importing settings, from Settings → Export and import: once a file (or the one in a
// repository) is read, a page there shows what it would add and change, and only its Import
// button does it. The window then reloads, as everything reads its settings when it starts.
import { useMemo, useState } from "react";
import { ImportPage, type ReadSettings } from "../components/settingsImport/ImportPage";
import type { SettingsPage } from "../components/SettingsDialog";
import type { ToastMessage } from "../components/Toast";
import { WarningIcon } from "../components/Icons";
import { t } from "../i18n";
import { useOpenApps } from "../lib/apps";
import { loadRecent } from "../lib/recent";
import { readSettingsText } from "../lib/settingsTransfer";
import { applyImport } from "./settingsImport/apply";
import type { ImportPlan } from "./settingsImport/plan";
import type { Here } from "./settingsImport/setting";
import { systemIsDark } from "./useAppearance";

export interface SettingsImport {
  /** Show what the settings in `text`, from `source`, would change; it throws when they aren't Tributary's. */
  read: (text: string, source: string) => void;
  /** The page that shows it, while there's something read. */
  page?: SettingsPage;
  /** Leave it: nothing is imported. */
  cancel: () => void;
}

export function useSettingsImport(notify: (toast: ToastMessage) => void): SettingsImport {
  const [file, setFile] = useState<ReadSettings | null>(null);
  const { apps } = useOpenApps();
  const here = useMemo((): Here | null => file && { storage: localStorage, repositories: loadRecent().map((repo) => repo.path), apps: apps ?? [], systemDark: systemIsDark() }, [file, apps]);
  const cancel = () => setFile(null);
  const apply = (plan: ImportPlan) => {
    try {
      applyImport(plan, localStorage);
    } catch (error) {
      notify({ text: t("settingsImport.couldntImportThem", { error: error instanceof Error ? error.message : String(error) }), icon: <WarningIcon size={14} /> });
      return;
    }
    window.location.reload();
  };
  return {
    read: (text, source) => {
      const { settings, exported } = readSettingsText(text);
      setFile({ source, exported, settings });
    },
    page: file && here ? { label: t("settingsTransferRow.importSettings"), content: <ImportPage file={file} here={here} onImport={apply} onCancel={cancel} />, onCancel: cancel } : undefined,
    cancel,
  };
}
