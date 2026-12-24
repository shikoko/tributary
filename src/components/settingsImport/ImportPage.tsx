// Before settings are imported: what the file adds and changes here, a row for each kind of
// setting, on a page of its own in Settings → Export and import. Nothing changes until Import.
import { useMemo, useState } from "react";
import { planImport, type ImportPlan } from "../../app/settingsImport/plan";
import type { Here, KindId } from "../../app/settingsImport/setting";
import { locale, t } from "../../i18n";
import { BackLink, Question } from "../commandSetup/parts";
import { SettingsPageButtons } from "../SettingsDialog";
import { Button } from "../ui/Button";
import { ImportRow } from "./ImportRow";
import { looksDifferent, NowAndAfter } from "./NowAndAfter";

/** Settings that were read, waiting to be imported. */
export interface ReadSettings {
  /** Where they're from: the file's name, or the repository's address. */
  source: string;
  /** When they were exported (ISO 8601), if the file says. */
  exported: string;
  settings: Record<string, string>;
}

/** "14 December", with the year when it isn't this one; null for a file that doesn't say. */
function exportedOn(exported: string, now = new Date()): string | null {
  const date = new Date(exported);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(locale(), { day: "numeric", month: "long", ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}

/** `set` with `item` in it if it wasn't, and without it if it was. */
function flipped<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  if (!next.delete(item)) next.add(item);
  return next;
}

interface Props {
  file: ReadSettings;
  here: Here;
  onImport: (plan: ImportPlan) => void;
  onCancel: () => void;
}

export function ImportPage({ file, here, onImport, onCancel }: Props) {
  const [off, setOff] = useState<ReadonlySet<KindId>>(new Set());
  const [open, setOpen] = useState<ReadonlySet<KindId>>(new Set());
  const plan = useMemo(() => planImport(file.settings, here, off), [file, here, off]);
  const { source } = file;
  const date = exportedOn(file.exported);
  const nothing = plan.kinds.length === 0;
  // They're there whatever is ticked, as the second one follows the ticks.
  const everything = useMemo(() => planImport(file.settings, here, new Set()), [file, here]);
  const pictures = looksDifferent(everything.now, everything.after, here.systemDark);
  return (
    <div className="setup import-page">
      <div className="setup-top">
        <BackLink label={t("settingsSections.exportAndImport")} onClick={onCancel} />
      </div>
      {nothing ? (
        <Question focus title={t("settingsImport.nothingToImport")} hint={t("settingsImport.theSettingsInSourceAreTheSame", { source })} />
      ) : (
        <>
          <Question focus title={t("settingsImport.whatDoYouWantToImport")} hint={date ? t("settingsImport.fromSourceExportedOnDate", { source, date }) : t("settingsImport.fromSource", { source })} />
          <div className="import-rows">
            {plan.kinds.map((kind) => (
              <ImportRow
                key={kind.id}
                kind={kind}
                themes={plan.withThemes}
                on={!off.has(kind.id)}
                onTick={() => setOff(flipped(off, kind.id))}
                open={open.has(kind.id)}
                onOpen={() => setOpen(flipped(open, kind.id))}
              >
                {kind.id === "appearance" && pictures && <NowAndAfter now={plan.now} after={plan.after} systemDark={here.systemDark} />}
              </ImportRow>
            ))}
          </div>
          <p className="import-stays">{t("settingsImport.everythingElseStays")}</p>
        </>
      )}
      <SettingsPageButtons>
        {nothing ? (
          <Button kind="secondary" onClick={onCancel}>
            {t("common.back")}
          </Button>
        ) : (
          <>
            <Button kind="secondary" onClick={onCancel}>
              {t("common.cancel")}
            </Button>
            <Button kind="primary" onClick={() => onImport(plan)} disabled={plan.added + plan.changed === 0}>
              {t("settingsRepositoryDialog.import")}
            </Button>
          </>
        )}
      </SettingsPageButtons>
    </div>
  );
}
