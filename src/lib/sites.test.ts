import { describe, expect, it } from "vitest";
import type { Forge, WebHost } from "../api";
import { accountSiteName, FORGES, forgeOf, forgeOfPage, SITES, siteOf, trackerSite } from "./sites";

const REPOS: Record<Forge, string> = {
  github: "https://github.com/northwind/atlas",
  gitlab: "https://gitlab.com/northwind/atlas",
  bitbucket: "https://bitbucket.org/northwind/atlas",
  forgejo: "https://codeberg.org/northwind/atlas",
};

describe("SITES", () => {
  it("has every site, each on its own kind of remote", () => {
    expect(FORGES.sort()).toEqual(["bitbucket", "forgejo", "github", "gitlab"]);
    const kinds = FORGES.map((forge) => SITES[forge].web);
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  it("finds the site of each kind of remote, and none for a server Tributary doesn't know", () => {
    const found = (["github", "gitlab", "bitbucket", "gitea", "other"] as WebHost[]).map((host) => forgeOf(host));
    expect(found).toEqual(["github", "gitlab", "bitbucket", "forgejo", null]);
    expect(forgeOf(undefined)).toBeNull();
    expect(siteOf("gitea")).toBe(SITES.forgejo);
    expect(siteOf("other")).toBeNull();
  });

  it("knows what each site calls things", () => {
    const words = (forge: Forge) => ({ name: SITES[forge].name, merge: SITES[forge].mergeRequests, pipelines: SITES[forge].pipelines, steps: SITES[forge].steps });
    expect(words("github")).toEqual({ name: "GitHub", merge: false, pipelines: false, steps: false });
    expect(words("gitlab")).toEqual({ name: "GitLab", merge: true, pipelines: true, steps: false });
    expect(words("bitbucket")).toEqual({ name: "Bitbucket", merge: false, pipelines: false, steps: true });
    expect(words("forgejo")).toEqual({ name: null, merge: false, pipelines: false, steps: false });
  });

  it("knows what can be done from the app on each site", () => {
    const can = (forge: Forge) => {
      const { controls, mergesByItself, asksTeams, squashTitle, tokenFromGit, releases, checkLogs } = SITES[forge];
      return { controls, mergesByItself, asksTeams, squashTitle, tokenFromGit, releases, checkLogs };
    };
    expect(can("github")).toEqual({ controls: true, mergesByItself: true, asksTeams: true, squashTitle: true, tokenFromGit: false, releases: true, checkLogs: true });
    expect(can("gitlab")).toEqual({ controls: true, mergesByItself: true, asksTeams: false, squashTitle: false, tokenFromGit: true, releases: true, checkLogs: true });
    expect(can("bitbucket")).toEqual({ controls: true, mergesByItself: false, asksTeams: false, squashTitle: false, tokenFromGit: false, releases: false, checkLogs: true });
    expect(can("forgejo")).toEqual({ controls: false, mergesByItself: false, asksTeams: true, squashTitle: false, tokenFromGit: false, releases: false, checkLogs: false });
  });

  it("keeps reviewers' names apart by spaces or commas, and on Bitbucket by commas only", () => {
    expect("ana, ben\ncho dee".split(SITES.github.reviewerSeparator)).toEqual(["ana", "ben", "cho", "dee"]);
    expect("Ana Lima, Ben Ode\nCho".split(SITES.bitbucket.reviewerSeparator).map((name) => name.trim())).toEqual(["Ana Lima", "Ben Ode", "Cho"]);
  });

  it("builds each site's pages", () => {
    const pages = (forge: Forge) => {
      const { commit, branch, newRequest, issue, mergeRequest, checks } = SITES[forge].pages;
      const repo = REPOS[forge];
      return {
        commit: commit(repo, "4c1d2e9"),
        branch: branch(repo, "feature/new icons"),
        newRequest: newRequest(repo, "feature/new icons"),
        issue: issue?.(repo, "12") ?? null,
        mergeRequest: mergeRequest?.(repo, "12") ?? null,
        checks: checks(`${repo}/pull/12`),
      };
    };
    expect(pages("github")).toEqual({
      commit: "https://github.com/northwind/atlas/commit/4c1d2e9",
      branch: "https://github.com/northwind/atlas/tree/feature/new%20icons",
      newRequest: "https://github.com/northwind/atlas/compare/feature/new%20icons?expand=1",
      issue: "https://github.com/northwind/atlas/issues/12",
      mergeRequest: null,
      checks: "https://github.com/northwind/atlas/pull/12/checks",
    });
    expect(pages("gitlab")).toEqual({
      commit: "https://gitlab.com/northwind/atlas/-/commit/4c1d2e9",
      branch: "https://gitlab.com/northwind/atlas/-/tree/feature/new%20icons",
      newRequest: "https://gitlab.com/northwind/atlas/-/merge_requests/new?merge_request%5Bsource_branch%5D=feature%2Fnew%20icons",
      issue: "https://gitlab.com/northwind/atlas/-/issues/12",
      mergeRequest: "https://gitlab.com/northwind/atlas/-/merge_requests/12",
      checks: "https://gitlab.com/northwind/atlas/pull/12/pipelines",
    });
    expect(pages("bitbucket")).toEqual({
      commit: "https://bitbucket.org/northwind/atlas/commits/4c1d2e9",
      branch: "https://bitbucket.org/northwind/atlas/branch/feature/new%20icons",
      newRequest: "https://bitbucket.org/northwind/atlas/pull-requests/new?source=feature%2Fnew%20icons",
      issue: null,
      mergeRequest: null,
      checks: "https://bitbucket.org/northwind/atlas/pull/12",
    });
    expect(pages("forgejo")).toEqual({
      commit: "https://codeberg.org/northwind/atlas/commit/4c1d2e9",
      branch: "https://codeberg.org/northwind/atlas/src/branch/feature/new%20icons",
      newRequest: "https://codeberg.org/northwind/atlas/compare/feature/new%20icons",
      issue: "https://codeberg.org/northwind/atlas/issues/12",
      mergeRequest: null,
      checks: "https://codeberg.org/northwind/atlas/pull/12",
    });
  });
});

describe("forgeOfPage", () => {
  it("finds the site a page is on by its server, and none for a server of its own", () => {
    expect(forgeOfPage("https://github.com/northwind/atlas/actions/runs/7/job/9")).toBe("github");
    expect(forgeOfPage("https://gitlab.com/northwind/atlas/-/jobs/9")).toBe("gitlab");
    expect(forgeOfPage("https://bitbucket.org/northwind/atlas/pipelines/results/4")).toBe("bitbucket");
    expect(forgeOfPage("https://codeberg.org/northwind/atlas/actions/runs/7")).toBe("forgejo");
    expect(forgeOfPage("https://git.northwind.example/atlas/-/jobs/9")).toBeNull();
    // Only the server itself, not one whose name starts the same.
    expect(forgeOfPage("https://github.company.example/atlas")).toBeNull();
  });
});

describe("accountSiteName", () => {
  it("names a site, or the server an account is on when it's another", () => {
    expect(accountSiteName("github", "github.com")).toBe("GitHub");
    expect(accountSiteName("gitlab", "gitlab.com")).toBe("GitLab");
    expect(accountSiteName("gitlab", "git.northwind.example")).toBe("git.northwind.example");
    expect(accountSiteName("bitbucket", "bitbucket.org")).toBe("Bitbucket");
    expect(accountSiteName("forgejo", "codeberg.org")).toBe("Codeberg");
    expect(accountSiteName("forgejo", "forge.northwind.example")).toBe("forge.northwind.example");
  });
});

describe("trackerSite", () => {
  it("is the site whose own issues a tracker is", () => {
    expect(trackerSite("github")).toBe("github");
    expect(trackerSite("gitlab")).toBe("gitlab");
    expect(trackerSite("forgejo")).toBe("forgejo");
    expect(trackerSite("jira")).toBeNull();
    expect(trackerSite("linear")).toBeNull();
  });
});
