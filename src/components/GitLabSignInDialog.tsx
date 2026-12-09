import { useState } from "react";
import { signInToGitLab, signInToGitLabWithBrowser, type GitLabAccount, type GitLabStatus } from "../api";
import { openInBrowser } from "../lib/weblinks";
import { Dialog } from "./Dialog";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";

const CREDENTIAL_MANAGER_URL = "https://gh.io/gcm";

/** "https://GitLab.example.com/" → "gitlab.example.com" (the server checks it properly). */
const cleanHost = (text: string) =>
  text
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();

/** GitLab's page for making a token that can use the API and push. */
export const newGitLabTokenUrl = (host: string) => `https://${host}/-/user_settings/personal_access_tokens?name=Tributary&scopes=api,write_repository`;

interface Props {
  /** The server signed in to before (or gitlab.com). */
  host: string;
  status: GitLabStatus | null;
  /** You're signed in to another account there already, which stays signed in. */
  another?: boolean;
  onCancel: () => void;
  onDone: (account: GitLabAccount, host: string) => void;
}

/** Sign in to gitlab.com or your own GitLab: in the browser with Git Credential Manager, or with a token. */
export function GitLabSignInDialog({ host: startHost, status, another = false, onCancel, onDone }: Props) {
  // Git Credential Manager signs in to a server's first account only.
  const browser = Boolean(status?.browserSignIn) && !another;
  const [host, setHost] = useState(startHost);
  const [token, setToken] = useState("");
  const [running, setRunning] = useState<"browser" | "token" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const server = cleanHost(host);

  const signIn = async (how: "browser" | "token") => {
    if (running || !server || (how === "token" && !token.trim())) return;
    setRunning(how);
    setError(null);
    try {
      const account = how === "browser" ? await signInToGitLabWithBrowser(server) : await signInToGitLab(server, token);
      onDone(account, server);
    } catch (e) {
      setError(String(e));
      setRunning(null);
    }
  };

  return (
    <Dialog
      title={another ? "Sign in to another GitLab account" : "Sign in to GitLab"}
      error={error}
      busy={running !== null}
      onCancel={onCancel}
      buttons={
        <>
          <Button kind="secondary" onClick={onCancel} disabled={running !== null}>
            Cancel
          </Button>
          <Button kind="primary" onClick={() => signIn("token")} disabled={running !== null || !server || !token.trim()}>
            {running === "token" ? "Checking…" : "Sign in"}
          </Button>
        </>
      }
    >
      {another ? (
        <p>
          Your other GitLab account stays signed in. Each project uses the account that can push to it, and the status bar shows which,
          to switch. Git's credential helper keeps the token, not Tributary.
        </p>
      ) : (
        <p>
          With your GitLab sign-in, Tributary lists your projects to clone, shows merge requests and their pipelines for private projects
          too, and git uses it to push. Git's credential helper keeps it, not Tributary.
        </p>
      )}
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          signIn("token");
        }}
      >
        <Field label="Server">
          <input
            className="text-input"
            value={host}
            onChange={(event) => {
              setHost(event.target.value);
              setError(null);
            }}
            placeholder="gitlab.com, or your company's, like gitlab.example.com"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            disabled={running !== null}
          />
        </Field>
        {browser && (
          <div className="sign-in-browser">
            <Button type="button" kind="outline" onClick={() => signIn("browser")} disabled={running !== null || !server}>
              <span className="button-label">{running === "browser" ? "Waiting for the browser…" : "Sign in with browser"}</span>
            </Button>
            <span className="hint">With Git Credential Manager.</span>
          </div>
        )}
        <Field label={browser ? "Or a personal access token" : "Personal access token"}>
          <input
            className="text-input"
            type="password"
            value={token}
            onChange={(event) => {
              setToken(event.target.value);
              setError(null);
            }}
            placeholder="glpat-…"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            autoFocus={!browser}
            disabled={running !== null}
          />
        </Field>
        <p className="hint">
          <Button type="button" kind="link" onClick={() => server && openInBrowser(newGitLabTokenUrl(server))} disabled={!server} data-url={server ? newGitLabTokenUrl(server) : undefined}>
            Make a token on {server || "GitLab"}
          </Button>{" "}
          with the “api” and “write_repository” scopes.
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
