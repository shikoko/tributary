import type { Forge, TrackerKind, WebHost } from "../api";

/**
 * What the interface knows about one of the sites pull (or merge) requests are on: what it
 * calls things, where its pages are, and what can be done there from the app. Every site's
 * are in `SITES`, so a new site is a new entry there (and its side in the backend), not a
 * check of its name in each place that differs.
 */
export interface Site {
  /** What to call it; null for a Forgejo server, which goes by its address (Codeberg, or its host). */
  name: string | null;
  /** The server its accounts are on unless another is chosen (Codeberg, for Forgejo). */
  server: string;
  /** Its accounts can be on other servers (a studio's own GitLab), which go by their address. */
  otherServers: boolean;
  /** The kind of remote its repositories are, as the backend reads them. */
  web: WebHost;
  /** Its own issues as a tracker, for `#12` in messages; null where Tributary doesn't read them. */
  issues: TrackerKind | null;
  /** It says "merge request", numbered `!12`, where the others say "pull request" (`#12`). */
  mergeRequests: boolean;
  /** It calls a request's checks its pipeline, and each check a job. */
  pipelines: boolean;
  /** Its pipelines' parts are steps, and a pipeline is run again whole: it can't run one step again. */
  steps: boolean;
  /** A request's draft state and reviewers are changed from the app, not only on the site. */
  controls: boolean;
  /** A request can be set to merge by itself once its checks pass. */
  mergesByItself: boolean;
  /** Teams (`@studio/artists`, as code owners name them) can be asked for a review, not only people. */
  asksTeams: boolean;
  /** How the names typed to ask for a review are kept apart: on Bitbucket, whose names have spaces in them, by commas. */
  reviewerSeparator: RegExp;
  /** A squash merge's message starts as the request's title and number; elsewhere as the site's own (left empty). */
  squashTitle: boolean;
  /** The API is used with the token git keeps for the server, which pushing or fetching once signs in; there's no sign-in to offer here. */
  tokenFromGit: boolean;
  /** A tag's release notes can be published on it. */
  releases: boolean;
  /** Why a check failed (its log) is shown in the app; on a Forgejo server it opens on the site. */
  checkLogs: boolean;
  /** Its pages, from a repository's page (`https://github.com/studio/feast`) or a request's. */
  pages: {
    commit: (repo: string, id: string) => string;
    branch: (repo: string, branch: string) => string;
    /** Where a request from `branch` is opened, into the repository's default branch. */
    newRequest: (repo: string, branch: string) => string;
    /** An issue (or, where they share numbers, a pull request) by its number. */
    issue: ((repo: string, number: string) => string) | null;
    /** A merge request by its number, where they're numbered apart from issues (`!12`). */
    mergeRequest: ((repo: string, number: string) => string) | null;
    /** Where a request's checks are: its own page, where that lists them. */
    checks: (request: string) => string;
  };
}

/** Each part of a branch name escaped, keeping the slashes. */
const path = (branch: string) => branch.split("/").map(encodeURIComponent).join("/");

/** Every site requests are on. */
export const SITES: Record<Forge, Site> = {
  github: {
    name: "GitHub",
    server: "github.com",
    otherServers: false,
    web: "github",
    issues: "github",
    mergeRequests: false,
    pipelines: false,
    steps: false,
    controls: true,
    mergesByItself: true,
    asksTeams: true,
    reviewerSeparator: /[\s,]+/,
    squashTitle: true,
    tokenFromGit: false,
    releases: true,
    checkLogs: true,
    pages: {
      commit: (repo, id) => `${repo}/commit/${id}`,
      branch: (repo, branch) => `${repo}/tree/${path(branch)}`,
      newRequest: (repo, branch) => `${repo}/compare/${path(branch)}?expand=1`,
      issue: (repo, number) => `${repo}/issues/${number}`,
      mergeRequest: null,
      checks: (request) => `${request}/checks`,
    },
  },
  gitlab: {
    name: "GitLab",
    server: "gitlab.com",
    otherServers: true,
    web: "gitlab",
    issues: "gitlab",
    mergeRequests: true,
    pipelines: true,
    steps: false,
    controls: true,
    mergesByItself: true,
    asksTeams: false,
    reviewerSeparator: /[\s,]+/,
    squashTitle: false,
    tokenFromGit: true,
    releases: true,
    checkLogs: true,
    pages: {
      commit: (repo, id) => `${repo}/-/commit/${id}`,
      branch: (repo, branch) => `${repo}/-/tree/${path(branch)}`,
      newRequest: (repo, branch) => `${repo}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(branch)}`,
      issue: (repo, number) => `${repo}/-/issues/${number}`,
      mergeRequest: (repo, number) => `${repo}/-/merge_requests/${number}`,
      checks: (request) => `${request}/pipelines`,
    },
  },
  bitbucket: {
    name: "Bitbucket",
    server: "bitbucket.org",
    otherServers: false,
    web: "bitbucket",
    issues: null,
    mergeRequests: false,
    pipelines: false,
    steps: true,
    controls: true,
    mergesByItself: false,
    asksTeams: false,
    reviewerSeparator: /[,\n]+/,
    squashTitle: false,
    tokenFromGit: false,
    releases: false,
    checkLogs: true,
    pages: {
      commit: (repo, id) => `${repo}/commits/${id}`,
      branch: (repo, branch) => `${repo}/branch/${path(branch)}`,
      newRequest: (repo, branch) => `${repo}/pull-requests/new?source=${encodeURIComponent(branch)}`,
      issue: null,
      mergeRequest: null,
      checks: (request) => request,
    },
  },
  forgejo: {
    name: null,
    server: "codeberg.org",
    otherServers: true,
    web: "gitea",
    issues: "forgejo",
    mergeRequests: false,
    pipelines: false,
    steps: false,
    // Drafts and reviewers are changed on the site, for now.
    controls: false,
    mergesByItself: false,
    asksTeams: true,
    reviewerSeparator: /[\s,]+/,
    squashTitle: false,
    tokenFromGit: false,
    releases: false,
    checkLogs: false,
    pages: {
      commit: (repo, id) => `${repo}/commit/${id}`,
      branch: (repo, branch) => `${repo}/src/branch/${path(branch)}`,
      newRequest: (repo, branch) => `${repo}/compare/${path(branch)}`,
      issue: (repo, number) => `${repo}/issues/${number}`,
      mergeRequest: null,
      checks: (request) => request,
    },
  },
};

/** Every site requests are on. */
export const FORGES = Object.keys(SITES) as Forge[];

/** The site a kind of remote is on, or null for a server Tributary doesn't know. */
export function forgeOf(host: WebHost | undefined): Forge | null {
  return FORGES.find((forge) => SITES[forge].web === host) ?? null;
}

/**
 * The site a page is on, by its address: GitHub, GitLab, Bitbucket or Codeberg; null for a
 * server of its own (a studio's GitLab, or a Forgejo server).
 */
export function forgeOfPage(url: string): Forge | null {
  return FORGES.find((forge) => url.startsWith(`https://${SITES[forge].server}/`)) ?? null;
}

/** What's known about the site a kind of remote is on, or null for a server Tributary doesn't know. */
export function siteOf(host: WebHost | undefined): Site | null {
  const forge = forgeOf(host);
  return forge ? SITES[forge] : null;
}

/** Codeberg's server: always among the Forgejo servers. */
export const CODEBERG = SITES.forgejo.server;

/** What to call a Forgejo server: Codeberg, or its address. */
export const forgejoName = (host: string) => (host === CODEBERG ? "Codeberg" : host);

/** What to call a site you have an account on: "GitHub", "GitLab" (or its server's address), "Bitbucket", "Codeberg" (or the Forgejo server's). */
export function accountSiteName(forge: Forge, host: string): string {
  const site = SITES[forge];
  if (site.otherServers && host !== site.server) return host;
  return site.name ?? forgejoName(host);
}

/** The site whose own issues a tracker is, or null for Jira and Linear. */
export function trackerSite(kind: TrackerKind): Forge | null {
  return FORGES.find((forge) => SITES[forge].issues === kind) ?? null;
}
