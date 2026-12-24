import { useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readSettingsFile, saveSettingsFile } from "../api";
import { folderName } from "../lib/customCommands";
import { collectSettings } from "../lib/settingsTransfer";
import type { SettingRow } from "./SettingsDialog";
import { SettingsRepositoryDialog } from "./SettingsRepositoryDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";

/** Every setting, as the JSON text that's exported. */
const exportedText = () => JSON.stringify(collectSettings(localStorage), null, 2);

/** Shows what settings that were read (as JSON text) would change; it throws when they aren't Tributary's. */
type OnRead = (text: string, source: string) => void;

/** A repository's address to show: without how it's reached, or a password that's in it. */
export const shownAddress = (url: string) => url.replace(/^[a-z+]+:\/\//i, "").replace(/^[^/]*@/, "").replace(/(\.git)?\/*$/, "");

/** A button opening the window for exporting to, or importing from, a git repository. */
function RepositoryButton({ mode, notify, onRead }: { mode: "export" | "import"; notify: (text: string) => void; onRead: OnRead }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind="outline" onClick={() => setOpen(true)}>
        <span className="button-label">{mode === "export" ? t("settingsTransferRow.exportToARepository") : t("settingsTransferRow.importFromARepository")}</span>
      </Button>
      {open && (
        <SettingsRepositoryDialog
          mode={mode}
          contents={exportedText}
          onRead={(text, url) => {
            setOpen(false);
            try {
              onRead(text, shownAddress(url));
            } catch (e) {
              notify(e instanceof Error ? e.message : String(e));
            }
          }}
          onDone={(message) => {
            setOpen(false);
            notify(message);
          }}
          onCancel={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * Settings: exporting every setting to a file or a git repository, and importing them back (on
 * another computer, say): `onRead` shows what the ones that were read would change.
 */
export function settingsTransferRows(notify: (text: string) => void, onRead: OnRead): SettingRow[] {
  const exportSettings = async () => {
    const file = await save({ title: t("settingsTransferRow.exportTributarysSettings"), defaultPath: "tributary-settings.json", filters: [{ name: t("settingsTransferRow.settings"), extensions: ["json"] }] });
    if (!file) return;
    const text = exportedText();
    try {
      await saveSettingsFile(file, text);
      notify(t("settingsTransferRow.exportedSettings", { settings: t("count.setting", { count: Object.keys(JSON.parse(text).settings).length }) }));
    } catch (e) {
      notify(String(e));
    }
  };
  const importSettings = async () => {
    const file = await open({ title: t("settingsTransferRow.importTributarysSettings"), multiple: false, directory: false, filters: [{ name: t("settingsTransferRow.settings"), extensions: ["json"] }] });
    if (typeof file !== "string") return;
    try {
      onRead(await readSettingsFile(file), folderName(file));
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };
  return [
    {
      kind: "custom",
      label: t("settingsTransferRow.exportYourSettings"),
      hint: t("settingsTransferRow.appearanceColumnsNoticesAndEachRepositorys"),
      content: (
        <div className="settings-buttons">
          <Button kind="outline" onClick={() => void exportSettings()}>
            <span className="button-label">{t("settingsTransferRow.exportToAFile")}</span>
          </Button>
          <RepositoryButton mode="export" notify={notify} onRead={onRead} />
        </div>
      ),
    },
    {
      kind: "custom",
      label: t("settingsTransferRow.importSettings"),
      hint: t("settingsTransferRow.exportedHereYouSeeWhatChanges"),
      content: (
        <div className="settings-buttons">
          <Button kind="outline" onClick={() => void importSettings()}>
            <span className="button-label">{t("settingsTransferRow.importFromAFile")}</span>
          </Button>
          <RepositoryButton mode="import" notify={notify} onRead={onRead} />
        </div>
      ),
    },
  ];
}
