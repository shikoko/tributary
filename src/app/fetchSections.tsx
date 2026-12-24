// The Fetching section of the Settings window, and its Fetch latest page. Part of
// settingsSections.
import { ClockIcon, FetchIcon } from "../components/Icons";
import { describeRun, nextRun, type ScheduleDays } from "../lib/schedule";
import type { SettingsSection } from "../components/SettingsDialog";
import { FETCH_MINUTES, SCHEDULE_TIMES } from "./constants";
import type { NewCommitNotices } from "./usePreferences";
import { Button } from "../components/ui/Button";
import { locale, t } from "../i18n";
import type { Options } from "./settingsSections";

/**
 * The Fetching section and its Fetch latest page: fetching in the background, what it tells
 * you about, and fetching every open repository on a schedule.
 */
export function fetchSections({ preferences, onFetchLatestNow }: Pick<Options, "preferences" | "onFetchLatestNow">): SettingsSection[] {
  const { autoFetch, setAutoFetch, fetchMinutes, setFetchMinutes, updateOthers, setUpdateOthers, newCommitNotices, setNewCommitNotices, requestNotices, setRequestNotices } = preferences;
  const { scheduleDays, setScheduleDays, scheduleTime, setScheduleTime, scheduleRun } = preferences;
  const next = nextRun(scheduleDays, scheduleTime, new Date());
  return [
    {
      id: "Fetching",
      title: t("settingsSections.fetching"),
      icon: <FetchIcon size={15} />,
      rows: [
        {
          kind: "toggle",
          label: t("settingsSections.fetchInTheBackground"),
          hint: t("settingsSections.keepsThePullAndPushCounts"),
          value: autoFetch,
          set: setAutoFetch,
        },
        {
          kind: "select",
          label: t("settingsSections.howOften"),
          value: String(fetchMinutes),
          options: FETCH_MINUTES.map((minutes) => ({ value: String(minutes), label: t("settingsSections.everyCountMinutes", { count: minutes }) })),
          set: (value) => setFetchMinutes(Number(value)),
          disabled: !autoFetch,
        },
        {
          kind: "toggle",
          label: t("settingsSections.updateOtherBranchesAutomatically"),
          hint: t("settingsSections.afterAFetchYourOtherBranches"),
          value: updateOthers,
          set: setUpdateOthers,
        },
        {
          kind: "select",
          label: t("common.newCommits"),
          hint: t("settingsSections.whenABackgroundFetchFindsNew"),
          value: newCommitNotices,
          options: [
            { value: "off", label: t("settingsSections.dontTellMe") },
            { value: "app", label: t("settingsSections.showAMessageInTributary") },
            { value: "system", label: t("settingsSections.alsoNotifyMeWhenTributaryIs") },
          ],
          set: (value) => setNewCommitNotices(value as NewCommitNotices),
          disabled: !autoFetch,
        },
        {
          kind: "select",
          label: t("settingsSections.yourPullRequests"),
          hint: t("settingsSections.reviewsAndCommentsOnThePull"),
          value: requestNotices,
          options: [
            { value: "off", label: t("settingsSections.dontTellMe") },
            { value: "app", label: t("settingsSections.showAMessageInTributary") },
            { value: "system", label: t("settingsSections.alsoNotifyMeWhenTributaryIs") },
          ],
          set: (value) => setRequestNotices(value as NewCommitNotices),
        },
      ],
    },
    {
      id: "Fetch latest",
      title: t("settingsSections.fetchLatest"),
      icon: <ClockIcon size={15} />,
      parent: "Fetching",
      rows: [
        {
          kind: "select",
          label: t("settingsSections.fetchTheLatestOfEveryOpen"),
          hint: t("settingsSections.fetchesEachOpenTabsRepositoryAnd"),
          value: scheduleDays,
          options: [
            { value: "off", label: t("settingsSections.onlyWhenIFetch") },
            { value: "weekdays", label: t("settingsSections.onWeekdays") },
            { value: "daily", label: t("settingsSections.everyDay") },
          ],
          set: (value) => setScheduleDays(value as ScheduleDays),
        },
        {
          kind: "select",
          label: t("settingsSections.at"),
          hint: next ? t("settingsSections.nextNext", { next: next.toLocaleString(locale(), { weekday: "long", hour: "2-digit", minute: "2-digit" }) }) : undefined,
          value: scheduleTime,
          options: (SCHEDULE_TIMES.includes(scheduleTime) ? SCHEDULE_TIMES : [scheduleTime, ...SCHEDULE_TIMES]).map((time) => ({ value: time, label: time })),
          set: setScheduleTime,
          disabled: scheduleDays === "off",
        },
        {
          kind: "custom",
          label: t("settingsSections.lastTime"),
          hint: scheduleRun
            ? `${new Date(scheduleRun.time).toLocaleString(locale(), { weekday: "long", hour: "2-digit", minute: "2-digit" })}: ${describeRun(scheduleRun)}.${scheduleRun.results
                .filter((result) => !result.ok)
                .map((result) => ` ${result.name}: ${result.message}`)
                .join("")}`
            : t("settingsSections.notYet"),
          content: (
            <Button kind="outline" onClick={onFetchLatestNow}>
              <FetchIcon size={14} />
              <span className="button-label">{t("settingsSections.fetchLatestNow")}</span>
            </Button>
          ),
        },
      ],
    },
  ];
}
