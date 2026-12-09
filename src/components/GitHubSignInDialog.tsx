import { useState } from "react";
import { signInToGitHub, signInToGitHubWithBrowser, type GitHubAccount, type GitHubStatus } from "../api";
import { openInBrowser } from "../lib/weblinks";
import { Dialog } from "./Dialog";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";

/** GitHub's page for making a classic token that can read and push private repositories. */
export const NEW_TOKEN_URL = "https://github.com/settings/tokens/new?description=Tributary&scopes=repo";
const CREDENTIAL_MANAGER_URL = "https://gh.io/gcm";

interface Props {
  status: GitHubStatus | null;
  /** You're signed in to another account there already, which stays signed in. */
  another?: boolean;
  onCancel: () => void;
  onDone: (account: GitHubAccount) => void;
}

/**
 * Sign in to GitHub: in the browser with Git Credential Manager, or with a token. Another
 * account, beside one signed in already, signs in with a token.
 */
export function GitHubSignInDialog({ status, another = false, onCancel, onDone }: Props) {
  const browser = Boolean(status?.browserSignIn) && !another;
  const [token, setToken] = useState("");
  const [running, setRunning] = useState<"browser" | "token" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signIn = async (how: "browser" | "token") => {
    if (running || (how === "token" && !token.trim())) return;
    setRunning(how);
    setError(null);
    try {
      onDone(how === "browser" ? await signInToGitHubWithBrowser() : await signInToGitHub(token));
    } catch (e) {
      setError(String(e));
      setRunning(null);
    }
  };

  return (
    <Dialog
      title={another ? "Sign in to another GitHub account" : "Sign in to GitHub"}
      error={error}
      busy={running !== null}
      onCancel={onCancel}
      buttons={
        <>
          <Button kind="secondary" onClick={onCancel} disabled={running !== null}>
            Cancel
          </Button>
          <Button kind="primary" onClick={() => signIn("token")} disabled={running !== null || !token.trim()}>
            {running === "token" ? "Checking…" : "Sign in"}
          </Button>
        </>
      }
    >
      {another ? (
        <p>
          Your other GitHub account stays signed in. Each repository uses the account that can push to it, and the status bar shows
          which, to switch. Git's credential helper keeps the token, not Tributary.
        </p>
      ) : (
        <p>
          With your GitHub sign-in, Tributary shows pull requests and their checks for private repositories too, and git uses it to
          push. Git's credential helper keeps it, not Tributary.
        </p>
      )}
      {browser && (
        <div className="sign-in-browser">
          <Button kind="outline" onClick={() => signIn("browser")} disabled={running !== null}>
            <span className="button-label">{running === "browser" ? "Waiting for the browser…" : "Sign in with browser"}</span>
          </Button>
          <span className="hint">With Git Credential Manager.</span>
        </div>
      )}
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          signIn("token");
        }}
      >
        <Field label={browser ? "Or a personal access token" : "Personal access token"}>
          <input
            className="text-input"
            type="password"
            value={token}
            onChange={(event) => {
              setToken(event.target.value);
              setError(null);
            }}
            placeholder="ghp_… or github_pat_…"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            autoFocus={!browser}
            disabled={running !== null}
          />
        </Field>
        <p className="hint">
          <Button type="button" kind="link" onClick={() => openInBrowser(NEW_TOKEN_URL)} data-url={NEW_TOKEN_URL}>
            Make a token on GitHub
          </Button>{" "}
          with the “repo” scope. A fine-grained token works too, with read and write access to contents and read access to pull
          requests and commit statuses.
        </p>
        {status && !status.canKeepToken && (
          <p className="hint warning">
            Git has no credential helper, so there's nowhere safe to keep a token.{" "}
            <Button type="button" kind="link" onClick={() => openInBrowser(CREDENTIAL_MANAGER_URL)} data-url={CREDENTIAL_MANAGER_URL}>
              Install Git Credential Manager
            </Button>{" "}
            first.
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
