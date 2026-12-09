import { useCallback, useEffect, useMemo, useState } from "react";
import {
  bitbucketStatus,
  forgejoStatus,
  gitHubStatus,
  gitLabStatus,
  signOutOfBitbucket,
  signOutOfForgejo,
  signOutOfGitHub,
  signOutOfGitLab,
  type BitbucketStatus,
  type ForgejoStatus,
  type GitHubStatus,
  type GitLabStatus,
} from "../api";
import { useStoredState } from "../lib/settings";
import type { ToastMessage } from "../components/Toast";
import type { Forge } from "../api";
export type { Forge };

/** The GitLab server people sign in to unless they choose another. */
export const GITLAB_COM = "gitlab.com";

/** Codeberg's server: always among the Forgejo servers. */
export const CODEBERG = "codeberg.org";

/** The Settings section with Codeberg and the other Forgejo servers. */
export const FORGEJO_SECTION = "Codeberg and Forgejo";

/** The Settings section for signing in to a site. */
export const accountSection = (forge: Forge) => (forge === "github" ? "GitHub" : forge === "gitlab" ? "GitLab" : forge === "bitbucket" ? "Bitbucket" : FORGEJO_SECTION);

/** What to call a Forgejo server: Codeberg, or its name. */
export const forgejoName = (host: string) => (host === CODEBERG ? "Codeberg" : host);

/** Who's signed in to one Forgejo server. */
export interface ForgejoServer {
  host: string;
  status: ForgejoStatus | null;
  error: string | null;
}

export interface Accounts {
  github: { status: GitHubStatus | null; error: string | null };
  gitlab: { status: GitLabStatus | null; error: string | null; host: string; setHost: (host: string) => void };
  bitbucket: { status: BitbucketStatus | null; error: string | null };
  /** Codeberg, then the other Forgejo servers you signed in to. */
  forgejo: {
    servers: ForgejoServer[];
    /** Keep `host` among the servers (after signing in to it). */
    add: (host: string) => void;
    /** The server the sign-in is for: one of them, or "" for another. */
    signingIn: string;
    setSigningIn: (host: string) => void;
  };
  /** Ask again who's signed in (after signing in, say). */
  recheck: () => void;
  /** Sign out (git forgets the token too), and say so. A Forgejo server other than Codeberg is forgotten too. */
  signOut: (forge: Forge, host?: string) => void;
}

/**
 * Who's signed in to GitHub, to your GitLab server, to Bitbucket and to your Forgejo servers,
 * going by the tokens git keeps. Asked once `active` (the start screen, Settings or the clone dialog is
 * showing), and again after `recheck`. Null until known.
 */
export function useAccounts(active: boolean, notify: (toast: ToastMessage) => void): Accounts {
  const [host, setHost] = useStoredState<string>("accounts.gitlab.host", GITLAB_COM);
  const [others, setOthers] = useStoredState<string[]>("accounts.forgejo.servers", []);
  const hosts = useMemo(() => [CODEBERG, ...others.filter((other) => other !== CODEBERG)], [others]);
  const [github, setGitHub] = useState<Accounts["github"]>({ status: null, error: null });
  const [gitlab, setGitLab] = useState<{ status: GitLabStatus | null; error: string | null }>({ status: null, error: null });
  const [bitbucket, setBitbucket] = useState<Accounts["bitbucket"]>({ status: null, error: null });
  const [forgejo, setForgejo] = useState<Record<string, Omit<ForgejoServer, "host">>>({});
  const [signingIn, setSigningIn] = useState(CODEBERG);
  const [checks, setChecks] = useState(0);
  useEffect(() => {
    if (!active) return;
    let live = true;
    gitHubStatus()
      .then((status) => live && setGitHub({ status, error: null }))
      .catch((e) => live && setGitHub({ status: null, error: String(e) }));
    gitLabStatus(host)
      .then((status) => live && setGitLab({ status, error: null }))
      .catch((e) => live && setGitLab({ status: null, error: String(e) }));
    bitbucketStatus()
      .then((status) => live && setBitbucket({ status, error: null }))
      .catch((e) => live && setBitbucket({ status: null, error: String(e) }));
    for (const server of hosts) {
      forgejoStatus(server)
        .then((status) => live && setForgejo((known) => ({ ...known, [server]: { status, error: null } })))
        .catch((e) => live && setForgejo((known) => ({ ...known, [server]: { status: null, error: String(e) } })));
    }
    return () => {
      live = false;
    };
  }, [active, checks, host, hosts]);
  const recheck = useCallback(() => setChecks((count) => count + 1), []);
  const add = useCallback(
    (server: string) => {
      if (server !== CODEBERG && !others.includes(server)) setOthers([...others, server]);
    },
    [others, setOthers],
  );
  const signOut = useCallback(
    (forge: Forge, server?: string) => {
      const forgejoHost = server ?? CODEBERG;
      const name = forge === "github" ? "GitHub" : forge === "gitlab" ? (host === GITLAB_COM ? "GitLab" : host) : forge === "bitbucket" ? "Bitbucket" : forgejoName(forgejoHost);
      const done = forge === "github" ? signOutOfGitHub() : forge === "gitlab" ? signOutOfGitLab(host) : forge === "bitbucket" ? signOutOfBitbucket() : signOutOfForgejo(forgejoHost);
      done
        .then(() => {
          notify({ text: `Signed out of ${name}` });
          if (forge === "forgejo" && forgejoHost !== CODEBERG) setOthers(others.filter((other) => other !== forgejoHost));
        })
        .catch((e) => notify({ text: `Couldn't sign out: ${e}` }))
        .finally(recheck);
    },
    [host, notify, others, recheck, setOthers],
  );
  const servers = useMemo(() => hosts.map((server) => ({ host: server, status: forgejo[server]?.status ?? null, error: forgejo[server]?.error ?? null })), [hosts, forgejo]);
  return {
    github,
    gitlab: { ...gitlab, host, setHost },
    bitbucket,
    forgejo: { servers, add, signingIn, setSigningIn },
    recheck,
    signOut,
  };
}

/**
 * Opens the sign-in for a site: for a Forgejo server, `host`'s (Codeberg when not given, ""
 * for one to type).
 */
export function openSignIn(accounts: Accounts, show: (overlay: "signIn" | "gitlabSignIn" | "forgejoSignIn" | "bitbucketSignIn") => void) {
  return (forge: Forge, host?: string) => {
    if (forge === "forgejo") accounts.forgejo.setSigningIn(host ?? CODEBERG);
    show(forge === "github" ? "signIn" : forge === "gitlab" ? "gitlabSignIn" : forge === "bitbucket" ? "bitbucketSignIn" : "forgejoSignIn");
  };
}
