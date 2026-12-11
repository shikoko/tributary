import type { ColumnOptions, LabelPlace } from "../components/CommitList";
import { appearanceRows } from "../components/AppearanceRows";
import { AiIcon, BranchIcon, ClockIcon, ColumnsIcon, ContrastIcon, DiffIcon, FetchIcon, ForkIcon, GearIcon, GitHubIcon, GlobeIcon, HistoryIcon, KeyIcon, LockIcon, SidebarIcon, TransferIcon, UserIcon } from "../components/Icons";
import { describeForkRun, type ForkSyncEvery } from "../lib/forks";
import { SshKeys } from "../components/SshKeys";
import { SIDEBAR_SECTIONS } from "../components/sidebar/WorkLists";
import { describeRun, nextRun, type ScheduleDays } from "../lib/schedule";
import type { SettingRow, SettingsSection } from "../components/SettingsDialog";
import type { BitbucketStatus, GitHubStatus, GitLabStatus } from "../api";
import { accountsOn, avatarName, BITBUCKET_ORG, CODEBERG, FORGEJO_SECTION, forgejoName, GITHUB_COM, GITLAB_COM, siteName, type Forge, type ForgejoServer, type SignedInAccount } from "./useAccounts";
import { Avatar } from "../components/Avatar";
import type { Theme } from "../lib/appearance";
import { FETCH_MINUTES, HISTORY_MINUTES, SCHEDULE_TIMES, ZOOM_LEVELS } from "./constants";
import type { NewCommitNotices, Preferences, ReleaseLocks, SubmoduleUpdates } from "./usePreferences";
import { Button } from "../components/ui/Button";
import { AI_SECTION } from "../lib/ai";
import { describeIdentity, type Identity } from "../lib/identities";
import { IdentityBadge } from "../components/IdentityBadge";
import { plural } from "../lib/format";

/** The Settings section with the diff and merge tools, to open it at. */
export const DIFF_SECTION = "Diff and merge";

/** The Settings section with your identities, to open it at. */
export const IDENTITIES_SECTION = "Identities";

interface Options {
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
  /** Which diff and merge tools git opens. */
  diffTools: SettingRow[];
  /** Writing commit messages with AI. */
  ai: SettingRow[];
  /** The editor and terminal "Open in …" uses. */
  apps: SettingRow[];
  /** Exporting the settings, and importing them back. */
  transfer: SettingRow[];
  /** The theme in use (for "Same as the system", the system's). */
  theme: Theme;
}

/** Everything in the Settings window: the app's own settings (each repository has its own window). */
export function settingsSections({ preferences, onFetchLatestNow, accounts, identities, diffTools, ai, apps, transfer, theme }: Options): SettingsSection[] {
  const { reopenTabs, setReopenTabs, autoFetch, setAutoFetch, fetchMinutes, setFetchMinutes, updateOthers, setUpdateOthers } = preferences;
  const { newCommitNotices, setNewCommitNotices, requestNotices, setRequestNotices, largeFileMB, setLargeFileMB, autoLock, setAutoLock, dense, setDense } = preferences;
  const { releaseLocks, setReleaseLocks, submoduleUpdates, setSubmoduleUpdates } = preferences;
  const { daySeparators, setDaySeparators, previews, setPreviews, profilePictures, setProfilePictures, prNumbers, setPrNumbers } = preferences;
  const { columnOptions, setColumnOptions, zoom, setZoom, hiddenSections, setHiddenSections } = preferences;
  const { historyMinutes, setHistoryMinutes, historyMaxMB, setHistoryMaxMB, historyDays, setHistoryDays } = preferences;
  const { scheduleDays, setScheduleDays, scheduleTime, setScheduleTime, scheduleRun } = preferences;
  const { forksShown, setForksShown, forksEvery, setForksEvery, forksRun } = preferences;
  const githubWho = whoOn(accounts.signedIn, "github", GITHUB_COM);
  const gitlabHost = accounts.gitlab?.host ?? GITLAB_COM;
  const gitlabWho = whoOn(accounts.signedIn, "gitlab", gitlabHost);
  const bitbucketWho = whoOn(accounts.signedIn, "bitbucket", BITBUCKET_ORG);
  const site = (forge: Forge, host: string, signIn: SettingRow, rejected: boolean) => siteRows(accounts.signedIn, forge, host, signIn, rejected, accounts.onSignIn, accounts.onSignOut);
  const next = nextRun(scheduleDays, scheduleTime, new Date());
  const looks = appearanceRows(preferences.appearance, preferences.setAppearance, theme);
  const zoomRow: SettingRow = {
    kind: "select",
    label: "Zoom",
    value: String(zoom),
    options: ZOOM_LEVELS.map((level) => ({ value: String(level), label: `${Math.round(level * 100)}%` })),
    set: (value) => setZoom(Number(value)),
  };
  const sections: SettingsSection[] = [
    {
      title: "General",
      icon: <GearIcon size={15} />,
      rows: [
        {
          kind: "toggle",
          label: "Simple mode",
          hint: "Get latest, your changes with their locks and Submit (commit and push in one), and what the team's working on, without branches and the commit graph. View → Simple Mode, or Full view, switches back.",
          value: preferences.simpleMode,
          set: preferences.setSimpleMode,
        },
        {
          kind: "toggle",
          label: "Offer tours",
          hint: "A short guided tour when you first come across something, like locks or Simple mode. Help → Tours has them all, any time.",
          value: !preferences.toursOff,
          set: (offered) => preferences.setToursOff(!offered),
        },
        {
          kind: "toggle",
          label: "Introduce Why Is a File Ignored…",
          hint: "What it does, before you choose a file (Repository → Tools).",
          value: !preferences.skipIgnoreIntro,
          set: (shown) => preferences.setSkipIgnoreIntro(!shown),
        },
        {
          kind: "toggle",
          label: "Reopen tabs on launch",
          hint: "The repositories you had open when you last quit open again.",
          value: reopenTabs,
          set: setReopenTabs,
        },
        ...apps,
        {
          kind: "select",
          label: "Submodules after a checkout or pull",
          hint: "When the commit recorded for a submodule changes, git leaves the submodule where it was until it's updated.",
          value: submoduleUpdates,
          options: [
            { value: "ask", label: "Offer to update them" },
            { value: "always", label: "Update them" },
            { value: "never", label: "Leave them as they are" },
          ],
          set: (value) => setSubmoduleUpdates(value as SubmoduleUpdates),
        },
      ],
    },
    {
      title: "Appearance",
      icon: <ContrastIcon size={15} />,
      rows: [...looks.look, zoomRow, looks.reset],
    },
    {
      title: "Graph",
      icon: <BranchIcon size={15} />,
      parent: "Appearance",
      rows: looks.graph,
    },
    {
      title: "Commit list",
      icon: <ColumnsIcon size={15} />,
      parent: "Appearance",
      rows: [
        { kind: "toggle", label: "Compact rows", value: dense, set: setDense },
        { kind: "toggle", label: "Day separators", value: daySeparators, set: setDaySeparators },
        {
          kind: "toggle",
          label: "Pull request numbers",
          hint: "On branch labels, beside the icon for the pull request's checks (a spinner while they run, a tick or a cross). Without them, labels leave more room for the branch's name; the sidebar always has them.",
          value: prNumbers,
          set: setPrNumbers,
        },
        { kind: "toggle", label: "Previews on hover", hint: "A commit's details when you rest the pointer on it.", value: previews, set: setPreviews },
        {
          kind: "toggle",
          label: "Profile pictures",
          hint: "Looked up by email address: on GitHub or GitLab for repositories there, otherwise on Gravatar (which gets a hash of the address).",
          value: profilePictures,
          set: setProfilePictures,
        },
        {
          kind: "toggle",
          label: "Checks on commits",
          hint: "A dot on each commit for its CI on GitHub, GitLab or a Forgejo server: green when the checks passed, red when they failed, amber while they run.",
          value: columnOptions.checks !== false,
          set: (on) => setColumnOptions({ ...columnOptions, checks: on }),
        },
        {
          kind: "select",
          label: "Branch labels",
          hint: "Beside the message, they take no column of their own, which leaves the messages more room in a narrow window.",
          value: columnOptions.labels ?? "column",
          options: [
            { value: "column", label: "In a column" },
            { value: "message", label: "Beside the message" },
          ],
          set: (value) => setColumnOptions({ ...columnOptions, labels: value as LabelPlace }),
        },
        {
          kind: "custom",
          label: "Columns",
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
          label: "Dates",
          value: columnOptions.dateFormat,
          options: [
            { value: "relative", label: "Relative (“3 hours ago”)" },
            { value: "exact", label: "Exact dates and times" },
          ],
          set: (value) => setColumnOptions({ ...columnOptions, dateFormat: value as ColumnOptions["dateFormat"] }),
          disabled: !columnOptions.date,
        },
        {
          kind: "select",
          label: "Which date",
          value: columnOptions.dateKind,
          options: [
            { value: "authored", label: "When it was written" },
            { value: "committed", label: "When it was committed" },
          ],
          set: (value) => setColumnOptions({ ...columnOptions, dateKind: value as ColumnOptions["dateKind"] }),
          disabled: !columnOptions.date,
        },
      ],
    },
    {
      title: "Sidebar",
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
    {
      title: "Accounts",
      icon: <UserIcon size={15} />,
      intro: "Signing in shows pull requests of private repositories, lists your repositories when cloning, and lets git push without asking.",
      rows: [
        {
          kind: "page",
          label: IDENTITIES_SECTION,
          hint:
            identities.list.length === 0
              ? "Who you commit and push as, like Work or Personal, chosen for each repository."
              : `${plural(identities.list.length, "identity", "identities")}: ${identities.list.map((identity) => identity.label).join(", ")}.`,
          to: IDENTITIES_SECTION,
        },
        { kind: "page", label: "GitHub", hint: accountSummary(githubWho, accounts.github !== null, accounts.githubError, Boolean(accounts.github?.tokenRejected)), to: "GitHub" },
        { kind: "page", label: "GitLab", hint: accountSummary(gitlabWho, accounts.gitlab !== null, accounts.gitlabError, Boolean(accounts.gitlab?.tokenRejected)), to: "GitLab" },
        { kind: "page", label: "Bitbucket", hint: accountSummary(bitbucketWho, accounts.bitbucket !== null, accounts.bitbucketError, Boolean(accounts.bitbucket?.tokenRejected)), to: "Bitbucket" },
        { kind: "page", label: FORGEJO_SECTION, hint: forgejoSummary(accounts.forgejo, accounts.signedIn), to: FORGEJO_SECTION },
        { kind: "page", label: "Forks", hint: "Your forks on GitHub, GitLab and Codeberg, and syncing them.", to: "Forks" },
      ],
    },
    {
      title: IDENTITIES_SECTION,
      icon: <UserIcon size={15} />,
      parent: "Accounts",
      intro:
        "An identity is the name and email on your commits, the key that signs them and the accounts you push with. Choose one for each repository from the status bar. Tributary saves it in that repository's git settings, so git in a terminal uses it too.",
      rows: [
        ...identities.list.map(
          (identity): SettingRow => ({
            kind: "custom",
            id: `identity:${identity.id}`,
            label: identity.label,
            hint: describeIdentity(identity, siteName),
            icon: <IdentityBadge identity={identity} size={22} />,
            content: (
              <Button kind="outline" onClick={() => identities.onEdit(identity)} aria-label={`Edit the identity ${identity.label}`}>
                <span className="button-label">Edit…</span>
              </Button>
            ),
          }),
        ),
        {
          kind: "custom",
          label: "New identity",
          hint:
            identities.list.length === 0
              ? "For example, one for work and one for your own projects. Only a name and email are required."
              : "For example, one for each client you work for. Only a name and email are required.",
          content: (
            <Button kind="outline" onClick={() => identities.onEdit(null)} aria-label="Add an identity">
              <span className="button-label">Add…</span>
            </Button>
          ),
        },
      ],
    },
    {
      title: "GitHub",
      icon: <GitHubIcon size={15} />,
      parent: "Accounts",
      intro: "Sign in to each GitHub account you use, like your own and your work's. Each repository uses the account that can push to it.",
      rows: site(
        "github",
        GITHUB_COM,
        accountRow({
          forge: "github",
          name: "GitHub",
          error: accounts.githubError,
          known: accounts.github !== null,
          rejected: Boolean(accounts.github?.tokenRejected),
          signedOut: "Sign in to see pull requests of private repositories, pick from your repositories when cloning, and push without being asked.",
          onSignIn: accounts.onSignIn,
        }),
        Boolean(accounts.github?.tokenRejected),
      ),
    },
    {
      title: "GitLab",
      icon: <GlobeIcon size={15} />,
      parent: "Accounts",
      intro: "Sign in to each GitLab account you use, like your own and your work's. Each project uses the account that can push to it.",
      rows: site(
        "gitlab",
        gitlabHost,
        accountRow({
          forge: "gitlab",
          name: accounts.gitlab && accounts.gitlab.host !== GITLAB_COM ? `GitLab (${accounts.gitlab.host})` : "GitLab",
          error: accounts.gitlabError,
          known: accounts.gitlab !== null,
          rejected: Boolean(accounts.gitlab?.tokenRejected),
          signedOut: "Sign in to gitlab.com or your company's GitLab to see merge requests of private projects, pick from your projects when cloning, and push without being asked.",
          onSignIn: accounts.onSignIn,
        }),
        Boolean(accounts.gitlab?.tokenRejected),
      ),
    },
    {
      title: "Bitbucket",
      icon: <GlobeIcon size={15} />,
      parent: "Accounts",
      intro: "Sign in to each Bitbucket account you use, like your own and your work's. Each repository uses the account that can push to it.",
      rows: site(
        "bitbucket",
        BITBUCKET_ORG,
        accountRow({
          forge: "bitbucket",
          name: "Bitbucket",
          error: accounts.bitbucketError,
          known: accounts.bitbucket !== null,
          rejected: Boolean(accounts.bitbucket?.tokenRejected),
          signedOut:
            "Sign in with your Atlassian account's email and an API token to see pull requests of private repositories, pick from your workspaces' repositories when cloning, and push without being asked.",
          onSignIn: accounts.onSignIn,
        }),
        Boolean(accounts.bitbucket?.tokenRejected),
      ),
    },
    {
      title: FORGEJO_SECTION,
      icon: <GlobeIcon size={15} />,
      parent: "Accounts",
      intro: "Codeberg, and any other server running Forgejo or Gitea.",
      rows: [
        ...accounts.forgejo.flatMap((server) => site("forgejo", server.host, forgejoRow(server, accounts.onSignIn), Boolean(server.status?.tokenRejected))),
        {
          kind: "custom",
          label: "Another server",
          hint: "Your company's or your own, like git.example.org.",
          content: (
            <Button kind="outline" onClick={() => accounts.onSignIn("forgejo", "")}>
              <span className="button-label">Add…</span>
            </Button>
          ),
        },
      ],
    },
    {
      title: "Forks",
      icon: <ForkIcon size={15} />,
      parent: "Accounts",
      rows: [
        {
          kind: "toggle",
          label: "Your forks",
          hint: "A Forks button in the toolbar, and View → Your Forks, open your forks on GitHub, GitLab and Forgejo servers like Codeberg, in one list: how far each one is behind the repository it was forked from, its new commits, and Sync, which brings them into the fork. GitHub and Codeberg sync a fork on their side; a GitLab fork is synced with git, when it has no commits of its own. You need to be signed in to the sites in Accounts.",
          value: forksShown,
          set: setForksShown,
        },
        {
          kind: "select",
          label: "Sync the forks with Auto on",
          hint: "While Tributary is open, and when it starts. Each fork has its Auto switch on the Forks screen. A fork whose own changes clash with its original's is left for you, and Tributary says which.",
          value: forksEvery,
          options: [
            { value: "hour", label: "Every hour" },
            { value: "day", label: "Every day" },
            { value: "off", label: "Only when I press Sync" },
          ],
          set: (value) => setForksEvery(value as ForkSyncEvery),
          disabled: !forksShown,
        },
        ...(forksRun && forksShown
          ? [
              {
                kind: "custom" as const,
                label: "Last time",
                hint: `${new Date(forksRun.time).toLocaleString(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit" })}: ${describeForkRun(forksRun) ?? "all up to date."}`,
                content: null,
              },
            ]
          : []),
      ],
    },
    {
      title: "SSH keys",
      icon: <KeyIcon size={15} />,
      rows: [{ kind: "block", label: "Your SSH keys", content: <SshKeys /> }],
    },
    {
      title: "Fetching",
      icon: <FetchIcon size={15} />,
      rows: [
        {
          kind: "toggle",
          label: "Fetch in the background",
          hint: "Keeps the pull and push counts current.",
          value: autoFetch,
          set: setAutoFetch,
        },
        {
          kind: "select",
          label: "How often",
          value: String(fetchMinutes),
          options: FETCH_MINUTES.map((minutes) => ({ value: String(minutes), label: minutes === 1 ? "Every minute" : `Every ${minutes} minutes` })),
          set: (value) => setFetchMinutes(Number(value)),
          disabled: !autoFetch,
        },
        {
          kind: "toggle",
          label: "Update other branches automatically",
          hint: "After a fetch, a branch you're not on that only has new commits on the remote, like main, is moved up to them. A branch with commits of its own is left as it is.",
          value: updateOthers,
          set: setUpdateOthers,
        },
        {
          kind: "select",
          label: "New commits",
          hint: "When a background fetch finds new commits on main, or on the branch yours tracks.",
          value: newCommitNotices,
          options: [
            { value: "off", label: "Don't tell me" },
            { value: "app", label: "Show a message in Tributary" },
            { value: "system", label: "Also notify me when Tributary is in the background" },
          ],
          set: (value) => setNewCommitNotices(value as NewCommitNotices),
          disabled: !autoFetch,
        },
        {
          kind: "select",
          label: "Your pull requests",
          hint: "Reviews and comments on the pull requests you opened (or from your branches), checks that finish or fail, and merges, on GitHub, GitLab and Forgejo servers.",
          value: requestNotices,
          options: [
            { value: "off", label: "Don't tell me" },
            { value: "app", label: "Show a message in Tributary" },
            { value: "system", label: "Also notify me when Tributary is in the background" },
          ],
          set: (value) => setRequestNotices(value as NewCommitNotices),
        },
      ],
    },
    {
      title: "Fetch latest",
      icon: <ClockIcon size={15} />,
      parent: "Fetching",
      rows: [
        {
          kind: "select",
          label: "Fetch the latest of every open repository",
          hint: "Fetches each open tab's repository and moves your branch forward when it can without merging (never past commits of your own, or changes it would overwrite), with its Git LFS files, so a big update is waiting when you start. Tributary has to be running and the computer awake; one that was asleep catches up within an hour of the time, or waits for the next day.",
          value: scheduleDays,
          options: [
            { value: "off", label: "Only when I fetch" },
            { value: "weekdays", label: "On weekdays" },
            { value: "daily", label: "Every day" },
          ],
          set: (value) => setScheduleDays(value as ScheduleDays),
        },
        {
          kind: "select",
          label: "At",
          hint: next ? `Next: ${next.toLocaleString(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit" })}` : undefined,
          value: scheduleTime,
          options: (SCHEDULE_TIMES.includes(scheduleTime) ? SCHEDULE_TIMES : [scheduleTime, ...SCHEDULE_TIMES]).map((time) => ({ value: time, label: time })),
          set: setScheduleTime,
          disabled: scheduleDays === "off",
        },
        {
          kind: "custom",
          label: "Last time",
          hint: scheduleRun
            ? `${new Date(scheduleRun.time).toLocaleString(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit" })}: ${describeRun(scheduleRun)}.${scheduleRun.results
                .filter((result) => !result.ok)
                .map((result) => ` ${result.name}: ${result.message}`)
                .join("")}`
            : "Not yet.",
          content: (
            <Button kind="outline" onClick={onFetchLatestNow}>
              <FetchIcon size={14} />
              <span className="button-label">Fetch latest now</span>
            </Button>
          ),
        },
      ],
    },
    {
      title: "Local history",
      icon: <HistoryIcon size={15} />,
      rows: [
        {
          kind: "select",
          label: "Keep snapshots of your changes",
          hint: "Every few minutes, the files you've changed but not committed are kept, so a crash or an overwrite doesn't lose your work. Repository → Local History… puts them back.",
          value: String(historyMinutes),
          options: [
            { value: "0", label: "Never" },
            ...HISTORY_MINUTES.map((minutes) => ({ value: String(minutes), label: `Every ${minutes} minutes` })),
          ],
          set: (value) => setHistoryMinutes(Number(value)),
        },
        {
          kind: "select",
          label: "Leave out files bigger than",
          hint: "A copy of every version of big files would fill the disk.",
          value: String(historyMaxMB),
          options: [10, 50, 200, 1000].map((mb) => ({ value: String(mb), label: mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB` })),
          set: (value) => setHistoryMaxMB(Number(value)),
          disabled: historyMinutes <= 0,
        },
        {
          kind: "select",
          label: "Keep them for",
          value: String(historyDays),
          options: [1, 3, 7, 14, 30].map((days) => ({ value: String(days), label: days === 1 ? "A day" : `${days} days` })),
          set: (value) => setHistoryDays(Number(value)),
          disabled: historyMinutes <= 0,
        },
      ],
    },
    {
      title: "Large files and Git LFS",
      icon: <LockIcon size={15} />,
      rows: [
        {
          kind: "select",
          label: "Warn about big files outside Git LFS",
          hint: "Committed into git itself, they stay in every clone forever.",
          value: String(largeFileMB),
          options: [1, 5, 10, 25, 50, 100].map((mb) => ({ value: String(mb), label: `Bigger than ${mb} MB` })),
          set: (value) => setLargeFileMB(Number(value)),
        },
        {
          kind: "toggle",
          label: "Lock files when I change them",
          hint: "Lockable files (like .uasset), as soon as you change one that nobody has locked.",
          value: autoLock,
          set: setAutoLock,
        },
        {
          kind: "select",
          label: "After pushing",
          hint: "Your locks on the files you pushed, so your teammates can work on them. Files you're still changing keep theirs.",
          value: releaseLocks,
          options: [
            { value: "ask", label: "Ask to release my locks" },
            { value: "always", label: "Release my locks" },
            { value: "never", label: "Keep my locks" },
          ],
          set: (value) => setReleaseLocks(value as ReleaseLocks),
        },
      ],
    },
    {
      title: DIFF_SECTION,
      icon: <DiffIcon size={15} />,
      rows: diffTools,
    },
    {
      title: AI_SECTION,
      icon: <AiIcon size={15} />,
      rows: ai,
    },

    {
      title: "Export and import",
      icon: <TransferIcon size={15} />,
      separated: true,
      rows: transfer,
    },
  ];
  return sections;
}

/** One site on the Accounts page: who's signed in there, in a few words. */
function accountSummary(who: string | null, known: boolean, error: string | null, rejected: boolean): string {
  if (who) return `Signed in as ${who}.`;
  if (error) return "Couldn't check.";
  if (!known) return "Checking…";
  return rejected ? "Sign in again: the token git keeps doesn't work any more." : "Not signed in.";
}

/** "a, b and c". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** Who you're signed in as on a site, like "maya-chen and maya-acme"; null for no one. */
function whoOn(signedIn: SignedInAccount[], forge: Forge, host: string): string | null {
  const here = accountsOn(signedIn, host).filter((account) => account.forge === forge && !account.rejected);
  if (here.length === 1) return `${here[0].login}${here[0].name ? ` (${here[0].name})` : ""}`;
  return here.length > 1 ? listed(here.map((account) => account.login)) : null;
}

/** The Forgejo servers on the Accounts page: the ones signed in to. */
function forgejoSummary(servers: ForgejoServer[], accounts: SignedInAccount[]): string {
  const signedIn = servers.filter((server) => whoOn(accounts, "forgejo", server.host)).map((server) => forgejoName(server.host));
  if (signedIn.length > 0) return `Signed in on ${listed(signedIn)}.`;
  if (servers.some((server) => !server.status && !server.error)) return "Checking…";
  return "Not signed in.";
}

/** An account's picture, or its initials. */
const picture = (account: SignedInAccount) => (account.picture ? <img src={account.picture} alt="" /> : <Avatar name={avatarName(account.login)} email="" size={22} />);

/**
 * A site's rows: one for each account you're signed in to there and one to add another, or
 * (signed in to none, or the default's token turned down) `signIn`'s.
 */
function siteRows(
  all: SignedInAccount[],
  forge: Forge,
  host: string,
  signIn: SettingRow,
  /** The token git keeps for the site's default account is turned down. */
  rejected: boolean,
  onSignIn: (forge: Forge, host?: string) => void,
  onSignOut: (forge: Forge, host?: string, user?: string) => void,
): SettingRow[] {
  const accounts = accountsOn(all, host).filter((account) => account.forge === forge);
  if (accounts.length === 0) return [signIn];
  const several = accounts.length > 1;
  const another = (
    <Button kind="outline" onClick={() => onSignIn(forge, host)}>
      <span className="button-label">{forge === "forgejo" ? "Another account…" : "Add…"}</span>
    </Button>
  );
  const rows: SettingRow[] = accounts.map((account, index) => {
    const role = !several ? "" : account.isDefault ? " Git uses it unless a repository chooses another." : " Repositories use it when it's the one that can push to them.";
    const signOut = (
      <Button kind="outline" onClick={() => onSignOut(forge, host, account.user)} aria-label={`Sign out of ${account.login}`}>
        <span className="button-label">Sign out</span>
      </Button>
    );
    return {
      kind: "custom",
      id: `${forge}:${host}:${account.user}`,
      label: signIn.label,
      icon: picture(account),
      hint: account.rejected
        ? `The token git keeps for ${account.login} doesn't work any more. Sign in again.`
        : `${index === 0 ? "Signed in" : "Also signed in"} as ${account.login}${account.name ? ` (${account.name})` : ""}.${role}${forge === "forgejo" ? "" : " Signing out makes git forget its token too."}`,
      content: account.rejected ? (
        <span className="settings-buttons">
          <Button kind="outline" onClick={() => onSignIn(forge, host)}>
            <span className="button-label">Sign in again…</span>
          </Button>
          {signOut}
        </span>
      ) : forge === "forgejo" && index === 0 ? (
        // A server's first row signs in to another account there.
        <span className="settings-buttons">
          {another}
          {signOut}
        </span>
      ) : (
        signOut
      ),
    };
  });
  // The default account's token was turned down: say so first.
  if (rejected && !accounts.some((account) => account.isDefault)) rows.unshift(signIn);
  if (forge !== "forgejo")
    rows.push({
      kind: "custom",
      id: `${forge}:${host}:another`,
      label: "Another account",
      hint: `Your work account, say. Signing in to it keeps ${several ? "the others" : accounts[0].login} signed in.`,
      content: another,
    });
  return rows;
}

/** A Forgejo server's row, when you aren't signed in there: why not, and a button to sign in. */
function forgejoRow(server: ForgejoServer, onSignIn: (forge: Forge, host?: string) => void): SettingRow {
  const { host, status, error } = server;
  return {
    kind: "custom",
    label: forgejoName(host),
    hint: error
      ? `Couldn't check: ${error}`
      : !status
        ? "Checking…"
        : status.tokenRejected
          ? "The token git keeps for it doesn't work any more. Sign in again."
          : host === CODEBERG
            ? "Not signed in."
            : "Not signed in any more.",
    content: (
      <Button kind="outline" onClick={() => onSignIn("forgejo", host)} disabled={!status && !error}>
        <span className="button-label">{status?.tokenRejected ? "Sign in again…" : "Sign in…"}</span>
      </Button>
    ),
  };
}

/** A site's row, when you aren't signed in there: why not, and a button to sign in. */
function accountRow({
  forge,
  name,
  error,
  known,
  rejected,
  signedOut,
  onSignIn,
}: {
  forge: Forge;
  name: string;
  error: string | null;
  known: boolean;
  rejected: boolean;
  signedOut: string;
  onSignIn: (forge: Forge) => void;
}): SettingRow {
  return {
    kind: "custom",
    label: name,
    hint: error ? `Couldn't check: ${error}` : !known ? "Checking…" : rejected ? `The token git keeps for ${name} doesn't work any more. Sign in again.` : signedOut,
    content: (
      <Button kind="outline" onClick={() => onSignIn(forge)} disabled={!known && !error}>
        <span className="button-label">{rejected ? "Sign in again…" : "Sign in…"}</span>
      </Button>
    ),
  };
}
