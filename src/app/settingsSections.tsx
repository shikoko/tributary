import type { ColumnOptions, LabelPlace } from "../components/CommitList";
import { appearanceRows } from "../components/AppearanceRows";
import { AiIcon, BranchIcon, ColumnsIcon, ContrastIcon, DiffIcon, ForkIcon, GearIcon, HistoryIcon, KeyIcon, LockIcon, SidebarIcon, TerminalIcon, TransferIcon } from "../components/Icons";
import { describeForkRun, type ForkSyncEvery } from "../lib/forks";
import { SshKeys } from "../components/SshKeys";
import { SIDEBAR_SECTIONS } from "../components/sidebar/WorkLists";
import type { SettingRow, SettingsPage, SettingsSection } from "../components/SettingsDialog";
import type { BitbucketStatus, GitHubStatus, GitLabStatus } from "../api";
import type { Forge, ForgejoServer, SignedInAccount } from "./useAccounts";
import type { Theme } from "../lib/appearance";
import { HISTORY_MINUTES, ZOOM_LEVELS } from "./constants";
import type { Preferences, ReleaseLocks, SubmoduleUpdates } from "./usePreferences";
import type { BranchDrops } from "../menus/dropChoice";
import { Button } from "../components/ui/Button";
import { AI_SECTION } from "../lib/ai";
import type { Identity } from "../lib/identities";
import { describeCommand, typedLine, type CustomCommand } from "../lib/customCommands";
import { availableLanguages, locale, SYSTEM, t } from "../i18n";
import { chosenLanguage, languageChoices, switchLanguage } from "../i18n/choices";
import { accountSections } from "./accountSections";
import { fetchSections } from "./fetchSections";

/** The Settings section with the diff and merge tools, to open it at. */
export const DIFF_SECTION = "Diff and merge";

/** The Settings section with your identities, to open it at. */
export { IDENTITIES_SECTION } from "./accountSections";
/** The Settings section with your custom commands, to open it at. */
export const CUSTOM_COMMANDS_SECTION = "Custom commands";
/** The SSH keys section's id, to open Settings at it. */
export const SSH_KEYS_SECTION = "SSH keys";

export interface Options {
  preferences: Preferences;
  /** Fetch the latest of every open repository now, as the schedule does. */
  onFetchLatestNow: () => void;
  /** Who's signed in to GitHub, GitLab, Bitbucket and the Forgejo servers. */
  accounts: {
    github: GitHubStatus | null;
    githubError: string | null;
    gitlab: GitLabStatus | null;
    gitlabError: string | null;
    bitbucket: BitbucketStatus | null;
    bitbucketError: string | null;
    forgejo: ForgejoServer[];
    /** Every account you're signed in to, site by site (each site's default first). */
    signedIn: SignedInAccount[];
    /** For a Forgejo server, `host`'s sign-in ("" for another server). */
    onSignIn: (forge: Forge, host?: string) => void;
    /** Sign out of `user` on the site (its default account when not given). */
    onSignOut: (forge: Forge, host?: string, user?: string) => void;
  };
  /** Your identities, like Work and Personal. */
  identities: {
    list: Identity[];
    /** Change one, or (null) make a new one. */
    onEdit: (identity: Identity | null) => void;
  };
  /** Your own commands, in the menus and the command palette. */
  customCommands: {
    list: CustomCommand[];
    /** Change one, or (null) make a new one. */
    onEdit: (command: CustomCommand | null) => void;
    /** One being made or changed, on a page of its own in place of the list. */
    page?: SettingsPage;
  };
  /** Which diff and merge tools git opens. */
  diffTools: SettingRow[];
  /** Writing commit messages with AI. */
  ai: SettingRow[];
  /** The editor and terminal "Open in …" uses. */
  apps: SettingRow[];
  /** Exporting the settings, and importing them back: the page that shows what an import changes, while there's one. */
  transfer: { rows: SettingRow[]; page?: SettingsPage };
  /** The theme in use (for "Same as the system", the system's). */
  theme: Theme;
  /** Open the Themes window. */
  onThemes: () => void;
}

/** Everything in the Settings window: the app's own settings (each repository has its own window). */
export function settingsSections({ preferences, onFetchLatestNow, accounts, identities, customCommands, diffTools, ai, apps, transfer, theme, onThemes }: Options): SettingsSection[] {
  const { reopenTabs, setReopenTabs, largeFileMB, setLargeFileMB, autoLock, setAutoLock, dense, setDense } = preferences;
  const { releaseLocks, setReleaseLocks, submoduleUpdates, setSubmoduleUpdates, branchDrops, setBranchDrops } = preferences;
  const { daySeparators, setDaySeparators, previews, setPreviews, profilePictures, setProfilePictures, prNumbers, setPrNumbers } = preferences;
  const { columnOptions, setColumnOptions, zoom, setZoom, hiddenSections, setHiddenSections } = preferences;
  const { historyMinutes, setHistoryMinutes, historyMaxMB, setHistoryMaxMB, historyDays, setHistoryDays } = preferences;
  const { forksShown, setForksShown, forksEvery, setForksEvery, forksRun } = preferences;
  const looks = appearanceRows(preferences.appearance, preferences.setAppearance, theme, onThemes);
  const zoomRow: SettingRow = {
    kind: "select",
    label: t("settingsSections.zoom"),
    value: String(zoom),
    options: ZOOM_LEVELS.map((level) => ({ value: String(level), label: `${Math.round(level * 100)}%` })),
    set: (value) => setZoom(Number(value)),
  };
  const sections: SettingsSection[] = [
    {
      id: "General",
      title: t("settingsSections.general"),
      icon: <GearIcon size={15} />,
      rows: [
        // Only once there's a language besides English to choose.
        ...(availableLanguages().length > 1 ? [languageRow()] : []),
        {
          kind: "toggle",
          label: t("settingsSections.simpleMode"),
          hint: t("settingsSections.getLatestYourChangesWithTheir"),
          value: preferences.simpleMode,
          set: preferences.setSimpleMode,
        },
        {
          kind: "toggle",
          label: t("settingsSections.offerTours"),
          hint: t("settingsSections.aShortGuidedTourWhenYou"),
          value: !preferences.toursOff,
          set: (offered) => preferences.setToursOff(!offered),
        },
        {
          kind: "toggle",
          label: t("settingsSections.introduceWhyIsAFileIgnored"),
          hint: t("settingsSections.whatItDoesBeforeYouChoose"),
          value: !preferences.skipIgnoreIntro,
          set: (shown) => preferences.setSkipIgnoreIntro(!shown),
        },
        {
          kind: "toggle",
          label: t("settingsSections.reopenTabsOnLaunch"),
          hint: t("settingsSections.theRepositoriesYouHadOpenWhen"),
          value: reopenTabs,
          set: setReopenTabs,
        },
        ...apps,
        {
          kind: "select",
          label: t("settingsSections.submodulesAfterACheckoutOrPull"),
          hint: t("settingsSections.whenTheCommitRecordedForA"),
          value: submoduleUpdates,
          options: [
            { value: "ask", label: t("settingsSections.offerToUpdateThem") },
            { value: "always", label: t("settingsSections.updateThem") },
            { value: "never", label: t("settingsSections.leaveThemAsTheyAre") },
          ],
          set: (value) => setSubmoduleUpdates(value as SubmoduleUpdates),
        },
        {
          kind: "select",
          label: t("settingsSections.whenYouDropABranchOnACommit"),
          hint: t("settingsSections.holdShiftAsYouDropToSeeEveryChoice"),
          value: branchDrops,
          options: [
            { value: "ask", label: t("settingsSections.showTheChoices") },
            { value: "move", label: t("settingsSections.moveTheBranchThere") },
            { value: "movePush", label: t("settingsSections.moveTheBranchThereAndPushIt") },
            { value: "merge", label: t("settingsSections.mergeItIntoTheCheckedOutBranch") },
            { value: "mergeCommit", label: t("settingsSections.mergeItWithAMergeCommit") },
            { value: "squash", label: t("settingsSections.squashItIntoTheCheckedOutBranch") },
            { value: "rebase", label: t("settingsSections.rebaseTheCheckedOutBranchOntoIt") },
          ],
          set: (value) => setBranchDrops(value as BranchDrops),
        },
      ],
    },
    {
      id: "Appearance",
      title: t("settingsSections.appearance"),
      icon: <ContrastIcon size={15} />,
      rows: [...looks.look, zoomRow, looks.reset],
    },
    {
      id: "Graph",
      title: t("common.graph"),
      icon: <BranchIcon size={15} />,
      parent: "Appearance",
      rows: looks.graph,
    },
    {
      id: "Commit list",
      title: t("settingsSections.commitList"),
      icon: <ColumnsIcon size={15} />,
      parent: "Appearance",
      rows: [
        { kind: "toggle", label: t("settingsSections.compactRows"), value: dense, set: setDense },
        { kind: "toggle", label: t("common.daySeparators"), value: daySeparators, set: setDaySeparators },
        {
          kind: "toggle",
          label: t("settingsSections.pullRequestNumbers"),
          hint: t("settingsSections.onBranchLabelsBesideTheIcon"),
          value: prNumbers,
          set: setPrNumbers,
        },
        { kind: "toggle", label: t("settingsSections.previewsOnHover"), hint: t("settingsSections.aCommitsDetailsWhenYouRest"), value: previews, set: setPreviews },
        {
          kind: "toggle",
          label: t("settingsSections.profilePictures"),
          hint: t("settingsSections.lookedUpByEmailAddressOn"),
          value: profilePictures,
          set: setProfilePictures,
        },
        {
          kind: "toggle",
          label: t("settingsSections.checksOnCommits"),
          hint: t("settingsSections.aDotOnEachCommitFor"),
          value: columnOptions.checks !== false,
          set: (on) => setColumnOptions({ ...columnOptions, checks: on }),
        },
        {
          kind: "select",
          label: t("settingsSections.branchLabels"),
          hint: t("settingsSections.besideOrUnderTheMessageThey"),
          value: columnOptions.labels ?? "column",
          options: [
            { value: "column", label: t("settingsSections.inAColumn") },
            { value: "message", label: t("settingsSections.besideTheMessage") },
            { value: "under", label: t("settingsSections.underTheMessage") },
          ],
          set: (value) => setColumnOptions({ ...columnOptions, labels: value as LabelPlace }),
        },
        {
          kind: "custom",
          label: t("settingsSections.columns"),
          content: (
            <span className="settings-checks">
              {(["author", "date", "sha"] as const).map((column) => (
                <label key={column} className="checkbox">
                  <input
                    type="checkbox"
                    checked={columnOptions[column]}
                    onChange={() => setColumnOptions({ ...columnOptions, [column]: !columnOptions[column] })}
                  />
                  {column === "sha" ? "SHA" : column[0].toUpperCase() + column.slice(1)}
                </label>
              ))}
            </span>
          ),
        },
        {
          kind: "select",
          label: t("settingsSections.dates"),
          value: columnOptions.dateFormat,
          options: [
            { value: "relative", label: t("settingsSections.relative3HoursAgo") },
            { value: "exact", label: t("settingsSections.exactDatesAndTimes") },
          ],
          set: (value) => setColumnOptions({ ...columnOptions, dateFormat: value as ColumnOptions["dateFormat"] }),
          disabled: !columnOptions.date,
        },
        {
          kind: "select",
          label: t("settingsSections.whichDate"),
          value: columnOptions.dateKind,
          options: [
            { value: "authored", label: t("settingsSections.whenItWasWritten") },
            { value: "committed", label: t("settingsSections.whenItWasCommitted") },
          ],
          set: (value) => setColumnOptions({ ...columnOptions, dateKind: value as ColumnOptions["dateKind"] }),
          disabled: !columnOptions.date,
        },
      ],
    },
    {
      id: "Sidebar",
      title: t("settingsSections.sidebar"),
      icon: <SidebarIcon size={15} />,
      parent: "Appearance",
      // The same switches as the menu by the sidebar's filter.
      rows: SIDEBAR_SECTIONS.map(
        (entry): SettingRow => ({
          kind: "toggle",
          label: entry.title,
          hint: entry.hint || undefined,
          value: !hiddenSections.includes(entry.id),
          set: (shown) => setHiddenSections(shown ? hiddenSections.filter((id) => id !== entry.id) : [...hiddenSections, entry.id]),
        }),
      ),
    },
    ...accountSections({ accounts, identities }),
    {
      id: "Forks",
      title: t("settingsSections.forks"),
      icon: <ForkIcon size={15} />,
      parent: "Accounts",
      rows: [
        {
          kind: "toggle",
          label: t("common.yourForks"),
          hint: t("settingsSections.aForksButtonInTheToolbar"),
          value: forksShown,
          set: setForksShown,
        },
        {
          kind: "select",
          label: t("settingsSections.syncTheForksWithAutoOn"),
          hint: t("settingsSections.whileTributaryIsOpenAndWhen"),
          value: forksEvery,
          options: [
            { value: "hour", label: t("settingsSections.everyHour") },
            { value: "day", label: t("settingsSections.everyDay") },
            { value: "off", label: t("settingsSections.onlyWhenIPressSync") },
          ],
          set: (value) => setForksEvery(value as ForkSyncEvery),
          disabled: !forksShown,
        },
        ...(forksRun && forksShown
          ? [
              {
                kind: "custom" as const,
                label: t("settingsSections.lastTime"),
                hint: `${new Date(forksRun.time).toLocaleString(locale(), { weekday: "long", hour: "2-digit", minute: "2-digit" })}: ${describeForkRun(forksRun) ?? t("settingsSections.allUpToDate")}`,
                content: null,
              },
            ]
          : []),
      ],
    },
    {
      id: SSH_KEYS_SECTION,
      title: t("settingsSections.sshKeys"),
      icon: <KeyIcon size={15} />,
      rows: [{ kind: "block", label: t("settingsSections.yourSshKeys"), content: <SshKeys /> }],
    },
    ...fetchSections({ preferences, onFetchLatestNow }),
    {
      id: "Local history",
      title: t("common.localHistory"),
      icon: <HistoryIcon size={15} />,
      rows: [
        {
          kind: "select",
          label: t("settingsSections.keepSnapshotsOfYourChanges"),
          hint: t("settingsSections.everyFewMinutesTheFilesYouve"),
          value: String(historyMinutes),
          options: [
            { value: "0", label: t("settingsSections.never") },
            ...HISTORY_MINUTES.map((minutes) => ({ value: String(minutes), label: t("settingsSections.everyMinutesMinutes", { minutes }) })),
          ],
          set: (value) => setHistoryMinutes(Number(value)),
        },
        {
          kind: "select",
          label: t("settingsSections.leaveOutFilesBiggerThan"),
          hint: t("settingsSections.aCopyOfEveryVersionOf"),
          value: String(historyMaxMB),
          options: [10, 50, 200, 1000].map((mb) => ({ value: String(mb), label: mb >= 1000 ? t("settingsSections.valueGb", { value: mb / 1000 }) : t("settingsSections.mbMb", { mb }) })),
          set: (value) => setHistoryMaxMB(Number(value)),
          disabled: historyMinutes <= 0,
        },
        {
          kind: "select",
          label: t("settingsSections.keepThemFor"),
          value: String(historyDays),
          options: [1, 3, 7, 14, 30].map((days) => ({ value: String(days), label: t("settingsSections.countDays", { count: days }) })),
          set: (value) => setHistoryDays(Number(value)),
          disabled: historyMinutes <= 0,
        },
      ],
    },
    {
      id: "Large files and Git LFS",
      title: t("settingsSections.largeFilesAndGitLfs"),
      icon: <LockIcon size={15} />,
      rows: [
        {
          kind: "select",
          label: t("settingsSections.warnAboutBigFilesOutsideGit"),
          hint: t("settingsSections.committedIntoGitItselfTheyStay"),
          value: String(largeFileMB),
          options: [1, 5, 10, 25, 50, 100].map((mb) => ({ value: String(mb), label: t("settingsSections.biggerThanMbMb", { mb }) })),
          set: (value) => setLargeFileMB(Number(value)),
        },
        {
          kind: "toggle",
          label: t("settingsSections.lockFilesWhenIChangeThem"),
          hint: t("settingsSections.lockableFilesLikeUassetAsSoon"),
          value: autoLock,
          set: setAutoLock,
        },
        {
          kind: "select",
          label: t("settingsSections.afterPushing"),
          hint: t("settingsSections.yourLocksOnTheFilesYou"),
          value: releaseLocks,
          options: [
            { value: "ask", label: t("settingsSections.askToReleaseMyLocks") },
            { value: "always", label: t("settingsSections.releaseMyLocks") },
            { value: "never", label: t("settingsSections.keepMyLocks") },
          ],
          set: (value) => setReleaseLocks(value as ReleaseLocks),
        },
      ],
    },
    {
      id: DIFF_SECTION,
      title: t("settingsSections.diffAndMerge"),
      icon: <DiffIcon size={15} />,
      rows: diffTools,
    },
    {
      id: AI_SECTION,
      title: t("settingsSections.ai"),
      icon: <AiIcon size={15} />,
      rows: ai,
    },
    {
      id: CUSTOM_COMMANDS_SECTION,
      title: t("customCommands.customCommands"),
      icon: <TerminalIcon size={15} />,
      intro: t("settingsSections.yourOwnCommandsLikeATeam"),
      page: customCommands.page,
      rows: [
        ...customCommands.list.map(
          (command): SettingRow => ({
            kind: "custom",
            id: `customCommand:${command.id}`,
            label: command.name,
            code: typedLine(command),
            hint: describeCommand(command),
            content: (
              <Button kind="outline" onClick={() => customCommands.onEdit(command)} aria-label={t("settingsSections.editTheCustomCommandName", { name: command.name })}>
                <span className="button-label">{t("common.edit")}</span>
              </Button>
            ),
          }),
        ),
        {
          kind: "custom",
          label: t("settingsSections.newCommand"),
          hint: t("settingsSections.forExampleAScriptYourTeam"),
          content: (
            <Button kind="outline" onClick={() => customCommands.onEdit(null)} aria-label={t("settingsSections.addACustomCommand")}>
              <span className="button-label">{t("settingsSections.add")}</span>
            </Button>
          ),
        },
      ],
    },

    {
      id: "Export and import",
      title: t("settingsSections.exportAndImport"),
      icon: <TransferIcon size={15} />,
      separated: true,
      ...transfer,
    },
  ];
  return sections;
}

/** The language of the interface: the system's, or one chosen (the window reloads in it). */
function languageRow(): SettingRow {
  return {
    kind: "select",
    label: t("language.language"),
    hint: t("language.hint"),
    value: chosenLanguage(),
    options: languageChoices().map((choice) => ({
      value: choice.value,
      label: choice.value === SYSTEM ? t("language.sameAsTheSystemLanguage", { language: choice.detail }) : choice.detail ? `${choice.label} · ${choice.detail}` : choice.label,
    })),
    set: switchLanguage,
  };
}
