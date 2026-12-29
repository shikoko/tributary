// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signInToBitbucket, signInToForgejo, signInToGitHub, signInToGitHubWithBrowser, signInToGitLab, signInToGitLabWithBrowser } from "../../api";
import { copyText } from "../../lib/clipboard";
import { openInBrowser } from "../../lib/weblinks";
import { later, person, render, screen } from "../../test/interface";
import { BitbucketSignInDialog } from "../BitbucketSignInDialog";
import { ForgejoSignInDialog } from "../ForgejoSignInDialog";
import { GitHubSignInDialog } from "../GitHubSignInDialog";
import { GitLabSignInDialog } from "../GitLabSignInDialog";
import { cleanHost } from "./fields";

vi.mock("../../api", async (original) => ({
  ...(await original<typeof import("../../api")>()),
  signInToGitHub: vi.fn(),
  signInToGitHubWithBrowser: vi.fn(),
  signInToGitLab: vi.fn(),
  signInToGitLabWithBrowser: vi.fn(),
  signInToForgejo: vi.fn(),
  signInToBitbucket: vi.fn(),
}));
vi.mock("../../lib/weblinks", () => ({ openInBrowser: vi.fn() }));
vi.mock("../../lib/clipboard", () => ({ copyText: vi.fn(() => Promise.resolve()) }));

const github = vi.mocked(signInToGitHub);
const githubBrowser = vi.mocked(signInToGitHubWithBrowser);
const gitlab = vi.mocked(signInToGitLab);
const gitlabBrowser = vi.mocked(signInToGitLabWithBrowser);
const forgejo = vi.mocked(signInToForgejo);
const bitbucket = vi.mocked(signInToBitbucket);
const browse = vi.mocked(openInBrowser);

// What git can do on this computer: sign in in the browser, and keep a token.
const both = { browserSignIn: true, canKeepToken: true } as never;
const tokenOnly = { browserSignIn: false, canKeepToken: true } as never;
const nowhereToKeep = { browserSignIn: false, canKeepToken: false } as never;

const signInButton = () => screen.getByRole("button", { name: "Sign in" });
const disabled = (element: HTMLElement) => element.hasAttribute("disabled");

beforeEach(() => {
  for (const fake of [github, githubBrowser, gitlab, gitlabBrowser, forgejo, bitbucket, browse]) fake.mockReset();
});

describe("a server's address", () => {
  it("is kept as its host, in lower case", () => {
    expect(cleanHost("  https://GitLab.Example.com/ ")).toBe("gitlab.example.com");
    expect(cleanHost("http://git.studio.example//")).toBe("git.studio.example");
    expect(cleanHost("codeberg.org")).toBe("codeberg.org");
  });
});

describe("signing in to GitHub", () => {
  it("signs in with a token once one is typed, with Enter as well", async () => {
    const you = person();
    const onDone = vi.fn();
    github.mockResolvedValue({ login: "maya-chen" } as never);
    render(<GitHubSignInDialog status={tokenOnly} onCancel={vi.fn()} onDone={onDone} />);
    expect(screen.getByRole("alertdialog", { name: "Sign in to GitHub" })).toBeTruthy();
    // No browser sign-in without Git Credential Manager: the token field is the first thing.
    expect(screen.queryByRole("button", { name: "Sign in with browser" })).toBeNull();
    const token = screen.getByLabelText("Personal access token");
    expect(document.activeElement).toBe(token);
    expect(disabled(signInButton())).toBe(true);
    await you.type(token, "   ");
    expect(disabled(signInButton())).toBe(true);
    await you.type(token, "ghp_example{Enter}");
    expect(github).toHaveBeenCalledWith("   ghp_example");
    expect(onDone).toHaveBeenCalledWith({ login: "maya-chen" });
  });

  it("offers the browser first, and says it's waiting for it", async () => {
    const you = person();
    const answer = later<never>();
    githubBrowser.mockReturnValue(answer.promise);
    render(<GitHubSignInDialog status={both} onCancel={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByLabelText("Or a personal access token")).toBeTruthy();
    await you.click(screen.getByRole("button", { name: "Sign in with browser" }));
    const waiting = screen.getByRole("button", { name: "Waiting for the browser…" });
    expect(disabled(waiting)).toBe(true);
    expect(disabled(screen.getByRole("button", { name: "Cancel" }))).toBe(true);
    expect(disabled(screen.getByLabelText("Or a personal access token"))).toBe(true);
    expect(githubBrowser).toHaveBeenCalledTimes(1);
  });

  it("asks another account for a token, since the browser signs in to the first one only", () => {
    render(<GitHubSignInDialog status={both} another onCancel={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByRole("alertdialog", { name: "Sign in to another GitHub account" })).toBeTruthy();
    expect(screen.getByText(/Your other GitHub account stays signed in/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign in with browser" })).toBeNull();
  });

  it("says what went wrong, and clears it once the token changes", async () => {
    const you = person();
    github.mockRejectedValue("GitHub didn't accept that token.");
    render(<GitHubSignInDialog status={tokenOnly} onCancel={vi.fn()} onDone={vi.fn()} />);
    await you.type(screen.getByLabelText("Personal access token"), "bad{Enter}");
    expect(screen.getByText("GitHub didn't accept that token.")).toBeTruthy();
    // It can be tried again.
    expect(disabled(signInButton())).toBe(false);
    await you.type(screen.getByLabelText("Personal access token"), "x");
    expect(screen.queryByText("GitHub didn't accept that token.")).toBeNull();
  });

  it("opens GitHub's page for a token", async () => {
    const you = person();
    render(<GitHubSignInDialog status={tokenOnly} onCancel={vi.fn()} onDone={vi.fn()} />);
    await you.click(screen.getByRole("button", { name: "Make a token on GitHub" }));
    expect(browse).toHaveBeenCalledWith("https://github.com/settings/tokens/new?description=Tributary&scopes=repo");
  });
});

describe("signing in to GitLab", () => {
  it("signs in to the server as typed, cleaned up, and says where to make a token", async () => {
    const you = person();
    const onDone = vi.fn();
    gitlab.mockResolvedValue({ username: "maya" } as never);
    render(<GitLabSignInDialog host="" status={tokenOnly} onCancel={vi.fn()} onDone={onDone} />);
    const make = () => screen.getByRole("button", { name: /^Make a token on/ });
    expect(make().textContent).toBe("Make a token on GitLab");
    expect(disabled(make())).toBe(true);
    await you.type(screen.getByLabelText("Server"), "https://GitLab.Example.com/");
    expect(make().textContent).toBe("Make a token on gitlab.example.com");
    expect(make().getAttribute("data-url")).toBe("https://gitlab.example.com/-/user_settings/personal_access_tokens?name=Tributary&scopes=api,write_repository");
    // A server and no token can't sign in yet.
    expect(disabled(signInButton())).toBe(true);
    await you.type(screen.getByLabelText("Personal access token"), "glpat-example");
    await you.click(signInButton());
    expect(gitlab).toHaveBeenCalledWith("gitlab.example.com", "glpat-example");
    expect(onDone).toHaveBeenCalledWith({ username: "maya" }, "gitlab.example.com");
  });

  it("signs in in the browser once a server is given, and only once at a time", async () => {
    const you = person();
    const answer = later<never>();
    gitlabBrowser.mockReturnValue(answer.promise);
    render(<GitLabSignInDialog host="" status={both} onCancel={vi.fn()} onDone={vi.fn()} />);
    const browser = () => screen.getByRole("button", { name: /browser/ });
    expect(disabled(browser())).toBe(true);
    await you.type(screen.getByLabelText("Server"), "gitlab.com");
    await you.click(browser());
    expect(gitlabBrowser).toHaveBeenCalledWith("gitlab.com");
    expect(browser().textContent).toBe("Waiting for the browser…");
    await you.type(screen.getByLabelText("Server"), "{Enter}");
    expect(gitlab).not.toHaveBeenCalled();
  });

  it("says Checking… while it checks the token", async () => {
    const you = person();
    gitlab.mockReturnValue(later<never>().promise);
    render(<GitLabSignInDialog host="gitlab.com" status={tokenOnly} onCancel={vi.fn()} onDone={vi.fn()} />);
    await you.type(screen.getByLabelText("Personal access token"), "glpat-example{Enter}");
    expect(disabled(screen.getByRole("button", { name: "Checking…" }))).toBe(true);
    await you.type(screen.getByLabelText("Personal access token"), "{Enter}");
    expect(gitlab).toHaveBeenCalledTimes(1);
  });
});

describe("signing in to a Forgejo server", () => {
  it("doesn't ask which server once one is chosen", async () => {
    const you = person();
    const onDone = vi.fn();
    forgejo.mockResolvedValue({ username: "maya" } as never);
    render(<ForgejoSignInDialog host="codeberg.org" status={tokenOnly} onCancel={vi.fn()} onDone={onDone} />);
    expect(screen.getByRole("alertdialog", { name: "Sign in to Codeberg" })).toBeTruthy();
    expect(screen.queryByLabelText("Server")).toBeNull();
    expect(screen.getByRole("button", { name: "Make a token on Codeberg" }).getAttribute("data-url")).toBe("https://codeberg.org/user/settings/applications");
    const token = screen.getByLabelText("Access token");
    expect(document.activeElement).toBe(token);
    await you.type(token, "forgejo-token{Enter}");
    expect(forgejo).toHaveBeenCalledWith("codeberg.org", "forgejo-token");
    expect(onDone).toHaveBeenCalledWith({ username: "maya" }, "codeberg.org");
  });

  it("asks which server when none is chosen, starting there", async () => {
    const you = person();
    render(<ForgejoSignInDialog host="" status={null} another onCancel={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByRole("alertdialog", { name: "Sign in to a Forgejo or Gitea server" })).toBeTruthy();
    // Another account on a server not chosen yet: what signing in does, as for the first.
    expect(screen.getByText(/With your sign-in, Tributary lists your repositories/)).toBeTruthy();
    const server = screen.getByLabelText("Server");
    expect(document.activeElement).toBe(server);
    expect(screen.getByRole("button", { name: "Make a token on the server" })).toBeTruthy();
    await you.type(server, "https://Git.Studio.example/");
    expect(screen.getByRole("button", { name: "Make a token on git.studio.example" })).toBeTruthy();
  });
});

describe("signing in to Bitbucket", () => {
  it("starts from the email signed in before, and lists the token's scopes to copy", async () => {
    const you = person();
    render(<BitbucketSignInDialog status={{ canKeepToken: true, account: { email: "maya@example.com" } } as never} onCancel={vi.fn()} onDone={vi.fn()} />);
    expect((screen.getByLabelText("Atlassian account email") as HTMLInputElement).value).toBe("maya@example.com");
    expect(document.activeElement).toBe(screen.getByLabelText("API token"));
    expect(document.querySelectorAll(".token-scopes li").length).toBe(8);
    await you.click(screen.getByRole("button", { name: "Copy the scopes" }));
    expect(vi.mocked(copyText).mock.calls[0][0].split("\n")).toHaveLength(8);
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("starts another account from no email", () => {
    render(<BitbucketSignInDialog status={{ canKeepToken: true, account: { email: "maya@example.com" } } as never} another onCancel={vi.fn()} onDone={vi.fn()} />);
    expect((screen.getByLabelText("Atlassian account email") as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(screen.getByLabelText("Atlassian account email"));
  });

  it("shows git's note in the same dialog before it closes, when there is one", async () => {
    const you = person();
    const onDone = vi.fn();
    const account = { username: "maya-chen", email: "maya@example.com", gitNote: "Run git config --global credential.bitbucketValidateStoredCredentials false" };
    bitbucket.mockResolvedValue(account as never);
    render(<BitbucketSignInDialog status={null} onCancel={vi.fn()} onDone={onDone} />);
    const dialog = screen.getByRole("alertdialog");
    await you.type(screen.getByLabelText("Atlassian account email"), "maya@example.com");
    await you.type(screen.getByLabelText("API token"), "ATATT3x-example{Enter}");
    expect(bitbucket).toHaveBeenCalledWith("maya@example.com", "ATATT3x-example");
    expect(onDone).not.toHaveBeenCalled();
    // The same dialog, not a new one opening over it.
    expect(screen.getByRole("alertdialog", { name: "Signed in to Bitbucket as maya-chen" })).toBe(dialog);
    expect(screen.getByText(account.gitNote)).toBeTruthy();
    await you.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledWith(account);
  });

  it("closes straight away without a note", async () => {
    const you = person();
    const onDone = vi.fn();
    bitbucket.mockResolvedValue({ username: "maya-chen", email: "maya@example.com", gitNote: null } as never);
    render(<BitbucketSignInDialog status={null} onCancel={vi.fn()} onDone={onDone} />);
    await you.type(screen.getByLabelText("Atlassian account email"), "maya@example.com");
    await you.type(screen.getByLabelText("API token"), "ATATT3x-example{Enter}");
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("every site's sign-in", () => {
  const sites = {
    GitHub: (status: never) => <GitHubSignInDialog status={status} onCancel={vi.fn()} onDone={vi.fn()} />,
    GitLab: (status: never) => <GitLabSignInDialog host="gitlab.com" status={status} onCancel={vi.fn()} onDone={vi.fn()} />,
    Codeberg: (status: never) => <ForgejoSignInDialog host="codeberg.org" status={status} onCancel={vi.fn()} onDone={vi.fn()} />,
    Bitbucket: (status: never) => <BitbucketSignInDialog status={status} onCancel={vi.fn()} onDone={vi.fn()} />,
  };

  for (const [site, draw] of Object.entries(sites)) {
    it(`${site}: says when git has nowhere to keep the token, and how to fix it`, async () => {
      const you = person();
      const view = render(draw(tokenOnly));
      expect(screen.queryByText(/nowhere safe to keep a token/)).toBeNull();
      view.unmount();
      render(draw(nowhereToKeep));
      expect(screen.getByText(/nowhere safe to keep a token/)).toBeTruthy();
      await you.click(screen.getByRole("button", { name: "Install Git Credential Manager" }));
      expect(browse).toHaveBeenCalledWith("https://gh.io/gcm");
    });

    it(`${site}: cancels with Cancel`, async () => {
      const you = person();
      const onCancel = vi.fn();
      const element = draw(tokenOnly);
      render({ ...element, props: { ...element.props, onCancel } });
      await you.click(screen.getByRole("button", { name: "Cancel" }));
      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  }
});
