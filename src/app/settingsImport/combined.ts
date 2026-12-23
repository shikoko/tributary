// The settings kept several in one: the commit list's columns, and who writes with AI.
import type { AiSetup } from "../../api";
import { DEFAULT_COLUMNS, type ColumnOptions } from "../../components/commitList/layout";
import { t } from "../../i18n";
import { DEFAULT_SETUP, PROVIDERS, STYLES } from "../../lib/ai";
import { choice, isObject, names, onOff, said, setting, type Setting } from "./setting";

const LABELS = { column: t("settingsSections.inAColumn"), message: t("settingsSections.besideTheMessage"), under: t("settingsSections.underTheMessage") };
const DATES = { relative: t("settingsSections.relative3HoursAgo"), exact: t("settingsSections.exactDatesAndTimes") };
const KINDS_OF_DATE = { authored: t("settingsSections.whenItWasWritten"), committed: t("settingsSections.whenItWasCommitted") };

/** The parts of `value` that are ones this version knows, over the ones `here`. */
function known<T extends object>(value: Record<string, unknown>, here: T, valid: { [Part in keyof T]-?: (part: unknown) => boolean }): T {
  const next = { ...here };
  for (const part of Object.keys(valid) as (keyof T & string)[]) if (part in value && valid[part](value[part])) next[part] = value[part] as T[typeof part];
  return next;
}

const isBoolean = (value: unknown) => typeof value === "boolean";
const isText = (value: unknown) => typeof value === "string";
const oneOf = (options: object) => (value: unknown) => typeof value === "string" && Object.keys(options).includes(value);

const shownColumns = (columns: ColumnOptions) =>
  names([columns.author && t("common.author"), columns.date && t("common.date"), columns.sha && "SHA"].filter((name): name is string => Boolean(name)));

export const commitColumns = setting<ColumnOptions>({
  key: "columns.shown",
  kind: "commitList",
  fallback: DEFAULT_COLUMNS,
  read: (value, here) =>
    isObject(value)
      ? known<ColumnOptions>(value, here, { author: isBoolean, date: isBoolean, sha: isBoolean, checks: isBoolean, dateFormat: oneOf(DATES), dateKind: oneOf(KINDS_OF_DATE), labels: oneOf(LABELS) })
      : undefined,
  changes: (from, to) => [
    ...said(t("settingsSections.checksOnCommits"), onOff(from.checks !== false), onOff(to.checks !== false)),
    ...said(t("settingsSections.branchLabels"), LABELS[from.labels ?? "column"], LABELS[to.labels ?? "column"]),
    ...said(t("settingsSections.columns"), shownColumns(from), shownColumns(to)),
    ...said(t("settingsSections.dates"), DATES[from.dateFormat], DATES[to.dateFormat]),
    ...said(t("settingsSections.whichDate"), KINDS_OF_DATE[from.dateKind], KINDS_OF_DATE[to.dateKind]),
  ],
});

const providers = Object.fromEntries(PROVIDERS.map(({ value, label }) => [value, label]));
const modelOf = (setup: AiSetup) => setup.model || t("aiSettingsRows.automatic");

export const aiSetup: Setting[] = [
  setting<AiSetup>({
    key: "ai.setup",
    kind: "ai",
    fallback: DEFAULT_SETUP,
    read: (value, here) => (isObject(value) ? known<AiSetup>(value, here, { provider: oneOf(providers), model: isText, address: isText }) : undefined),
    changes: (from, to) => [
      ...said(t("aiSettingsRows.provider"), providers[from.provider], providers[to.provider]),
      ...said(t("aiSettingsRows.serversAddress"), from.address || t("common.none"), to.address || t("common.none")),
      ...said(t("aiSettingsRows.model"), modelOf(from), modelOf(to)),
    ],
  }),
  choice("ai", "ai.style", t("aiSettingsRows.style"), "repository", Object.fromEntries(STYLES.map(({ value, label }) => [value, label]))),
];
