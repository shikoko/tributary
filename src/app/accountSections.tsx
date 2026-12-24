// The Accounts section of the Settings window, and its pages: your identities, and each site
// you sign in to (GitHub, GitLab, Bitbucket, Codeberg and Forgejo). Part of settingsSections.
import { GitHubIcon, GlobeIcon, UserIcon } from "../components/Icons";
import type { SettingRow, SettingsSection } from "../components/SettingsDialog";
import { accountsOn, avatarName, BITBUCKET_ORG, CODEBERG, FORGEJO_SECTION, forgejoName, GITHUB_COM, GITLAB_COM, siteName, type Forge, type ForgejoServer, type SignedInAccount } from "./useAccounts";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/ui/Button";
import { describeIdentity } from "../lib/identities";
import { IdentityBadge } from "../components/IdentityBadge";
import { list, t } from "../i18n";
import type { Options } from "./settingsSections";

/** The Settings section with your identities, to open it at. */
export const IDENTITIES_SECTION = "Identities";

/** The Accounts page and the pages under it: your identities, and each site you sign in to. */
export function accountSections({ accounts, identities }: Pick<Options, "accounts" | "identities">): SettingsSection[] {
  const githubWho = whoOn(accounts.signedIn, "github", GITHUB_COM);
  const gitlabHost = accounts.gitlab?.host ?? GITLAB_COM;
  const gitlabWho = whoOn(accounts.signedIn, "gitlab", gitlabHost);
  const bitbucketWho = whoOn(accounts.signedIn, "bitbucket", BITBUCKET_ORG);
  const site = (forge: Forge, host: string, signIn: SettingRow, rejected: boolean) => siteRows(accounts.signedIn, forge, host, signIn, rejected, accounts.onSignIn, accounts.onSignOut);
  return [
    {
      id: "Accounts",
      title: t("settingsSections.accounts"),
      icon: <UserIcon size={15} />,
      intro: t("settingsSections.signingInShowsPullRequestsOf"),
      rows: [
        {
          kind: "page",
          label: t("settingsSections.identities"),
          hint:
            identities.list.length === 0
              ? t("settingsSections.whoYouCommitAndPushAs")
              : `${t("count.identity", { count: identities.list.length })}: ${identities.list.map((identity) => identity.label).join(", ")}.`,
          to: IDENTITIES_SECTION,
        },
        { kind: "page", label: "GitHub", hint: accountSummary(githubWho, accounts.github !== null, accounts.githubError, Boolean(accounts.github?.tokenRejected)), to: "GitHub" },
        { kind: "page", label: "GitLab", hint: accountSummary(gitlabWho, accounts.gitlab !== null, accounts.gitlabError, Boolean(accounts.gitlab?.tokenRejected)), to: "GitLab" },
        { kind: "page", label: "Bitbucket", hint: accountSummary(bitbucketWho, accounts.bitbucket !== null, accounts.bitbucketError, Boolean(accounts.bitbucket?.tokenRejected)), to: "Bitbucket" },
        { kind: "page", label: t("settingsSections.codebergAndForgejo"), hint: forgejoSummary(accounts.forgejo, accounts.signedIn), to: FORGEJO_SECTION },
        { kind: "page", label: t("settingsSections.forks"), hint: t("settingsSections.yourForksOnGithubGitlabAnd"), to: "Forks" },
      ],
    },
    {
      id: IDENTITIES_SECTION,
      title: t("settingsSections.identities"),
      icon: <UserIcon size={15} />,
      parent: "Accounts",
      intro:
        t("settingsSections.anIdentityIsTheNameAnd"),
      rows: [
        ...identities.list.map(
          (identity): SettingRow => ({
            kind: "custom",
            id: `identity:${identity.id}`,
            label: identity.label,
            hint: describeIdentity(identity, siteName),
            icon: <IdentityBadge identity={identity} size={22} />,
            content: (
              <Button kind="outline" onClick={() => identities.onEdit(identity)} aria-label={t("settingsSections.editTheIdentityIdentitylabel", { identityLabel: identity.label })}>
                <span className="button-label">{t("common.edit")}</span>
              </Button>
            ),
          }),
        ),
        {
          kind: "custom",
          label: t("settingsSections.newIdentity"),
          hint:
            identities.list.length === 0
              ? t("settingsSections.forExampleOneForWorkAnd")
              : t("settingsSections.forExampleOneForEachClient"),
          content: (
            <Button kind="outline" onClick={() => identities.onEdit(null)} aria-label={t("settingsSections.addAnIdentity")}>
              <span className="button-label">{t("settingsSections.add")}</span>
            </Button>
          ),
        },
      ],
    },
    {
      id: "GitHub",
      title: "GitHub",
      icon: <GitHubIcon size={15} />,
      parent: "Accounts",
      intro: t("settingsSections.signInToEachGithubAccount"),
      rows: site(
        "github",
        GITHUB_COM,
        accountRow({
          forge: "github",
          name: "GitHub",
          error: accounts.githubError,
          known: accounts.github !== null,
          rejected: Boolean(accounts.github?.tokenRejected),
          signedOut: t("settingsSections.signInToSeePullRequests"),
          onSignIn: accounts.onSignIn,
        }),
        Boolean(accounts.github?.tokenRejected),
      ),
    },
    {
      id: "GitLab",
      title: "GitLab",
      icon: <GlobeIcon size={15} />,
      parent: "Accounts",
      intro: t("settingsSections.signInToEachGitlabAccount"),
      rows: site(
        "gitlab",
        gitlabHost,
        accountRow({
          forge: "gitlab",
          name: accounts.gitlab && accounts.gitlab.host !== GITLAB_COM ? `GitLab (${accounts.gitlab.host})` : "GitLab",
          error: accounts.gitlabError,
          known: accounts.gitlab !== null,
          rejected: Boolean(accounts.gitlab?.tokenRejected),
          signedOut: t("settingsSections.signInToGitlabComOr"),
          onSignIn: accounts.onSignIn,
        }),
        Boolean(accounts.gitlab?.tokenRejected),
      ),
    },
    {
      id: "Bitbucket",
      title: "Bitbucket",
      icon: <GlobeIcon size={15} />,
      parent: "Accounts",
      intro: t("settingsSections.signInToEachBitbucketAccount"),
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
            t("settingsSections.signInWithYourAtlassianAccounts"),
          onSignIn: accounts.onSignIn,
        }),
        Boolean(accounts.bitbucket?.tokenRejected),
      ),
    },
    {
      id: FORGEJO_SECTION,
      title: t("settingsSections.codebergAndForgejo"),
      icon: <GlobeIcon size={15} />,
      parent: "Accounts",
      intro: t("settingsSections.codebergAndAnyOtherServerRunning"),
      rows: [
        ...accounts.forgejo.flatMap((server) => site("forgejo", server.host, forgejoRow(server, accounts.onSignIn), Boolean(server.status?.tokenRejected))),
        {
          kind: "custom",
          label: t("settingsSections.anotherServer"),
          hint: t("settingsSections.yourCompanysOrYourOwnLike"),
          content: (
            <Button kind="outline" onClick={() => accounts.onSignIn("forgejo", "")}>
              <span className="button-label">{t("settingsSections.add")}</span>
            </Button>
          ),
        },
      ],
    },
  ];
}

/** One site on the Accounts page: who's signed in there, in a few words. */
function accountSummary(who: string | null, known: boolean, error: string | null, rejected: boolean): string {
  if (who) return t("settingsSections.signedInAsWho", { who });
  if (error) return t("settingsSections.couldntCheck");
  if (!known) return t("common.checking");
  return rejected ? t("settingsSections.signInAgainTheTokenGit") : t("settingsSections.notSignedIn");
}

/** "a, b and c". */
const listed = (names: string[]) => list(names);

/** Who you're signed in as on a site, like "maya-chen and maya-acme"; null for no one. */
function whoOn(signedIn: SignedInAccount[], forge: Forge, host: string): string | null {
  const here = accountsOn(signedIn, host).filter((account) => account.forge === forge && !account.rejected);
  if (here.length === 1) return `${here[0].login}${here[0].name ? ` (${here[0].name})` : ""}`;
  return here.length > 1 ? listed(here.map((account) => account.login)) : null;
}

/** The Forgejo servers on the Accounts page: the ones signed in to. */
function forgejoSummary(servers: ForgejoServer[], accounts: SignedInAccount[]): string {
  const signedIn = servers.filter((server) => whoOn(accounts, "forgejo", server.host)).map((server) => forgejoName(server.host));
  if (signedIn.length > 0) return t("settingsSections.signedInOnListed", { listed: listed(signedIn) });
  if (servers.some((server) => !server.status && !server.error)) return t("common.checking");
  return t("settingsSections.notSignedIn");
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
      <span className="button-label">{forge === "forgejo" ? t("settingsSections.anotherAccount") : t("settingsSections.add")}</span>
    </Button>
  );
  const rows: SettingRow[] = accounts.map((account, index) => {
    const role = !several ? "" : account.isDefault ? t("settingsSections.gitUsesItUnless") : t("settingsSections.repositoriesUseItWhen");
    const signOut = (
      <Button kind="outline" onClick={() => onSignOut(forge, host, account.user)} aria-label={t("settingsSections.signOutOfLogin", { login: account.login })}>
        <span className="button-label">{t("settingsSections.signOut")}</span>
      </Button>
    );
    return {
      kind: "custom",
      id: `${forge}:${host}:${account.user}`,
      label: signIn.label,
      icon: picture(account),
      hint: account.rejected
        ? t("settingsSections.theTokenGitKeepsForLogin", { login: account.login })
        : t("settingsSections.valueAsLoginValue2RoleValue3", { value: index === 0 ? t("settingsSections.signedIn") : t("settingsSections.alsoSignedIn"), login: account.login, value2: account.name ? ` (${account.name})` : "", role, value3: forge === "forgejo" ? "" : t("settingsSections.signingOutMakesGitForgetIts") }),
      content: account.rejected ? (
        <span className="settings-buttons">
          <Button kind="outline" onClick={() => onSignIn(forge, host)}>
            <span className="button-label">{t("settingsSections.signInAgain")}</span>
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
      label: t("settingsSections.anotherAccount2"),
      hint: t("settingsSections.yourWorkAccountSaySigningIn", { value: several ? t("settingsSections.theOthers") : accounts[0].login }),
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
      ? t("settingsSections.couldntCheckError", { error })
      : !status
        ? t("common.checking")
        : status.tokenRejected
          ? t("settingsSections.theTokenGitKeepsForIt")
          : host === CODEBERG
            ? t("settingsSections.notSignedIn")
            : t("settingsSections.notSignedInAnyMore"),
    content: (
      <Button kind="outline" onClick={() => onSignIn("forgejo", host)} disabled={!status && !error}>
        <span className="button-label">{status?.tokenRejected ? t("settingsSections.signInAgain") : t("settingsSections.signIn")}</span>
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
    hint: error ? t("settingsSections.couldntCheckError", { error }) : !known ? t("common.checking") : rejected ? t("settingsSections.theTokenGitKeepsForName", { name }) : signedOut,
    content: (
      <Button kind="outline" onClick={() => onSignIn(forge)} disabled={!known && !error}>
        <span className="button-label">{rejected ? t("settingsSections.signInAgain") : t("settingsSections.signIn")}</span>
      </Button>
    ),
  };
}
