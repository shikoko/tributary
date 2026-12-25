// Every setting importing knows, but for the ones with a file of their own here: the colours
// (appearance.ts), the lists you made (lists.ts) and each repository's (repositories.ts).
// A new setting goes here too: known.test.ts fails until it does, or until settingsTransfer.ts
// says it stays on its computer.
import { SKIP_INTRO_KEY } from "../../components/IgnoreReasonDialog";
import { sortInWords } from "../../components/FileSortButton";
import { SIDEBAR_SECTIONS } from "../../components/sidebar/WorkLists";
import { availableLanguages, SYSTEM, t } from "../../i18n";
import { pickApps } from "../../lib/apps";
import { UPDATE_OTHERS_KEY } from "../../lib/branchUpdate";
import { ALL_KEY } from "../../lib/commitChanges";
import { FOLDED_KEY } from "../../lib/detailsParts";
import { BY_PATH, isFileSort, type FileSort } from "../../lib/fileSort";
import { fullForkKey } from "../../lib/forks";
import { forgejoName, GITLAB_COM } from "../useAccounts";
import { aiSetup, commitColumns } from "./combined";
import { amount, choice, gathered, isObject, isStrings, names, onOff, said, setting, toggle, unsaid, type Setting } from "./setting";

const NOTICES = { off: t("settingsSections.dontTellMe"), app: t("settingsSections.showAMessageInTributary"), system: t("settingsSections.alsoNotifyMeWhenTributaryIs") };
const megabytes = (mb: number) => (mb >= 1000 ? t("settingsSections.valueGb", { value: mb / 1000 }) : t("settingsSections.mbMb", { mb }));
const isNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const isBoolean = (value: unknown) => typeof value === "boolean";
/** A panel's name that's one of a few, or a part's own list: whatever it is, words can't say it here. */
const isText = (value: unknown) => typeof value === "string";

/** The editor or terminal chosen. One that isn't installed here changes nothing: the first found is used, as before. */
const app = (key: string, label: string, part: "editor" | "terminal") =>
  setting<string | null>({
    key,
    kind: "general",
    fallback: null,
    read: (value) => (typeof value === "string" ? value : undefined),
    changes: (from, to, { apps }) => {
      const name = (id: string | null) => pickApps(apps, id, id)[part]?.name ?? "";
      return said(label, name(from), name(to));
    },
  });

const general: Setting[] = [
  choice("general", "language", t("language.language"), SYSTEM, {
    [SYSTEM]: t("language.sameAsTheSystem"),
    ...Object.fromEntries(availableLanguages().map((language) => [language.code, language.name])),
  }),
  toggle("general", "view.simple", t("settingsSections.simpleMode"), false),
  toggle("general", "tours.off", t("settingsSections.offerTours"), false, (off) => !off),
  toggle("general", SKIP_INTRO_KEY, t("settingsSections.introduceWhyIsAFileIgnored"), false, (skipped) => !skipped),
  toggle("general", "reopenLast", t("settingsSections.reopenTabsOnLaunch"), true),
  app("apps.editor", t("appRows.editor"), "editor"),
  app("apps.terminal", t("appRows.terminal"), "terminal"),
  choice("general", "submodules.update", t("settingsSections.submodulesAfterACheckoutOrPull"), "ask", {
    ask: t("settingsSections.offerToUpdateThem"),
    always: t("settingsSections.updateThem"),
    never: t("settingsSections.leaveThemAsTheyAre"),
  }),
  choice("general", "drops.branch", t("settingsSections.whenYouDropABranchOnACommit"), "ask", {
    ask: t("settingsSections.showTheChoices"),
    move: t("settingsSections.moveTheBranchThere"),
    movePush: t("settingsSections.moveTheBranchThereAndPushIt"),
    merge: t("settingsSections.mergeItIntoTheCheckedOutBranch"),
    mergeCommit: t("settingsSections.mergeItWithAMergeCommit"),
    squash: t("settingsSections.squashItIntoTheCheckedOutBranch"),
    rebase: t("settingsSections.rebaseTheCheckedOutBranchOntoIt"),
  }),
  amount("general", "prune.idleMonths", t("settingsImport.oldBranchesToPrune"), 0, (months) => (months > 0 ? t("settingsImport.noCommitsForMonths", { months: t("count.month", { count: months }) }) : t("common.none"))),
  toggle("general", "updates.auto", t("aboutDialog.checkForUpdatesAutomatically"), true),
  toggle("general", "updates.beta", t("aboutDialog.getBetaVersions"), false),
];

const commitList: Setting[] = [
  toggle("commitList", "rows.compact", t("settingsSections.compactRows"), false),
  toggle("commitList", "list.daySeparators", t("common.daySeparators"), true),
  toggle("commitList", "list.prNumbers", t("settingsSections.pullRequestNumbers"), false),
  toggle("commitList", "previews", t("settingsSections.previewsOnHover"), true),
  toggle("commitList", "avatars.pictures", t("settingsSections.profilePictures"), true),
  commitColumns,
  toggle("commitList", "history.firstParent", t("settingsImport.onlyTheBranchsOwnHistory"), false),
  toggle("commitList", "history.onlyFileCommits", t("settingsImport.onlyAFilesCommits"), false),
  toggle("commitList", "search.onlyMatches", t("settingsImport.onlySearchMatches"), false),
];

const sidebar = setting<string[]>({
  key: "sidebar.hiddenSections",
  kind: "sidebar",
  fallback: [],
  read: (value) => (isStrings(value) ? value : undefined),
  changes: (from, to) => SIDEBAR_SECTIONS.flatMap(({ id, title }) => said(title, onOff(!from.includes(id)), onOff(!to.includes(id)))),
});

const accounts: Setting[] = [
  setting<string>({
    key: "accounts.gitlab.host",
    kind: "accounts",
    fallback: GITLAB_COM,
    read: (value) => (typeof value === "string" && value.trim() ? value : undefined),
    changes: (from, to) => said(t("settingsImport.gitlabServer"), from, to),
  }),
  gathered("accounts", "accounts.forgejo.servers", t("settingsImport.forgejoServers"), (hosts) => names(hosts.map(forgejoName))),
];

const forks: Setting[] = [
  toggle("forks", "forks.shown", t("common.yourForks"), false),
  choice("forks", "forks.every", t("settingsSections.syncTheForksWithAutoOn"), "hour", { hour: t("settingsSections.everyHour"), day: t("settingsSections.everyDay"), off: t("settingsSections.onlyWhenIPressSync") }),
  gathered("forks", "forks.auto", t("settingsImport.forksWithAutoOn"), (keys) => names(keys.map((key) => key.split("/").pop() ?? key)), fullForkKey),
];

const fetching: Setting[] = [
  toggle("fetching", "fetch.auto", t("settingsSections.fetchInTheBackground"), true),
  amount("fetching", "fetch.minutes", t("settingsSections.howOften"), 5, (minutes) => t("settingsSections.everyCountMinutes", { count: minutes })),
  toggle("fetching", UPDATE_OTHERS_KEY, t("settingsSections.updateOtherBranchesAutomatically"), false),
  choice("fetching", "notify.newCommits", t("common.newCommits"), "app", NOTICES),
  choice("fetching", "notify.pullRequests", t("settingsSections.yourPullRequests"), "app", NOTICES),
  choice("fetching", "schedule.days", t("settingsSections.fetchTheLatestOfEveryOpen"), "off", { off: t("settingsSections.onlyWhenIFetch"), weekdays: t("settingsSections.onWeekdays"), daily: t("settingsSections.everyDay") }),
  setting<string>({
    key: "schedule.time",
    kind: "fetching",
    fallback: "07:00",
    read: (value) => (typeof value === "string" && /^\d\d:\d\d$/.test(value) ? value : undefined),
    changes: (from, to) => said(t("settingsImport.fetchesAt"), from, to),
  }),
];

const history: Setting[] = [
  amount("history", "history.minutes", t("settingsSections.keepSnapshotsOfYourChanges"), 10, (minutes) => (minutes > 0 ? t("settingsSections.everyMinutesMinutes", { minutes }) : t("settingsSections.never"))),
  amount("history", "history.maxMB", t("settingsSections.leaveOutFilesBiggerThan"), 50, megabytes),
  amount("history", "history.days", t("settingsSections.keepThemFor"), 7, (days) => t("settingsSections.countDays", { count: days })),
];

const files: Setting[] = [
  amount("files", "files.largeMB", t("settingsSections.warnAboutBigFilesOutsideGit"), 10, (mb) => t("settingsSections.biggerThanMbMb", { mb })),
  toggle("files", "locks.auto", t("settingsSections.lockFilesWhenIChangeThem"), false),
  choice("files", "locks.release", t("settingsSections.afterPushing"), "ask", { ask: t("settingsSections.askToReleaseMyLocks"), always: t("settingsSections.releaseMyLocks"), never: t("settingsSections.keepMyLocks") }),
];

const diffs: Setting[] = [
  toggle("diffs", "diff.sideBySide", t("diffView.sideBySide"), false),
  toggle("diffs", "diff.wrap", t("diffView.wrapLines"), false),
  toggle("diffs", "diff.ignoreWhitespace", t("diffView.ignoreWhitespace"), false),
  toggle("diffs", "diff.modelsAsText", t("settingsImport.modelsAsText"), false),
  toggle("diffs", "diff.picturesAsText", t("settingsImport.picturesAsText"), false),
  choice("diffs", "diff.imageMode", t("diffImages.compareThePictures"), "side", {
    side: t("diffImages.sideBySide"),
    swipe: t("diffImages.swipe"),
    onion: t("diffImages.onionSkin"),
    pixels: t("diffImages.changedPixels"),
  }),
];

const ai: Setting[] = [
  toggle("ai", "ai.on", t("aiSettingsRows.writeCommitMessagesWithAi"), false),
  ...aiSetup,
];

const PANELS = t("settingsImport.whichPanelsAreOpen");
const SIZES = t("settingsImport.panelSizes");
const FOLDED = t("settingsImport.foldedParts");
const layout: Setting[] = [
  unsaid("layout", "sidebar.open", PANELS, true, isBoolean),
  unsaid("layout", "activity.open", PANELS, false, isBoolean),
  unsaid("layout", "details.tab", PANELS, "details", isText),
  unsaid("layout", "sidebar.width", SIZES, 220, isNumber),
  unsaid("layout", "details.width", SIZES, 380, isNumber),
  unsaid("layout", "details.changesWidth", SIZES, 600, isNumber),
  unsaid("layout", "columns", t("settingsImport.columnWidths"), { refs: null, graph: null }, isObject),
  unsaid("layout", "sidebar.collapsed", FOLDED, { tags: true }, isObject),
  unsaid<unknown>("layout", FOLDED_KEY, FOLDED, [], Array.isArray),
  unsaid<unknown>("layout", ALL_KEY, FOLDED, null, (value) => value === null || isBoolean(value)),
  choice("layout", "files.layout", t("filesLayoutSwitch.showTheFiles"), "list", { list: t("filesLayoutSwitch.list"), tree: t("filesLayoutSwitch.tree") }),
  setting<FileSort>({
    key: "files.sort",
    kind: "layout",
    fallback: BY_PATH,
    read: (value) => (isFileSort(value) ? value : undefined),
    changes: (from, to) => said(t("fileSort.sortTheFiles"), sortInWords(from), sortInWords(to)),
  }),
];

/** Every setting listed on the page, in its order there. */
export const SETTINGS: Setting[] = [
  amount("appearance", "zoom", t("settingsSections.zoom"), 1, (zoom) => `${Math.round(zoom * 100)}%`),
  ...commitList,
  sidebar,
  ...general,
  ...accounts,
  ...forks,
  ...fetching,
  ...history,
  ...files,
  ...diffs,
  ...ai,
  ...layout,
];

/**
 * Not settings, but what's been seen or typed already, so it needn't be again: brought along
 * with whatever's imported, without being listed. `keep` says what's kept, given what's here.
 */
export const REMEMBERED: { key: string; keep: (value: unknown, here: unknown) => unknown }[] = [
  ...["tours.seen", "tours.done"].map((key) => ({ key, keep: (value: unknown, here: unknown) => (isStrings(value) ? [...new Set([...(isStrings(here) ? here : []), ...value])] : undefined) })),
  { key: "ai.offered", keep: (value, here) => (value === true || here === true ? true : undefined) },
  // The repository to export to: the one here stays.
  { key: "settings.repository", keep: (value, here) => (typeof value === "string" && !here ? value : undefined) },
];
