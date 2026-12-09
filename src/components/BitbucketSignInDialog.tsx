import { useState } from "react";
import { signInToBitbucket, type BitbucketAccount, type BitbucketStatus } from "../api";
import { BITBUCKET_SCOPES, NEW_BITBUCKET_TOKEN_URL } from "../lib/bitbucket";
import { copyText } from "../lib/clipboard";
import { openInBrowser } from "../lib/weblinks";
import { Dialog } from "./Dialog";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";

const CREDENTIAL_MANAGER_URL = "https://gh.io/gcm";

interface Props {
  status: BitbucketStatus | null;
  /** You're signed in to another account there already, which stays signed in. */
  another?: boolean;
  onCancel: () => void;
  onDone: (account: BitbucketAccount) => void;
}

/**
 * Sign in to Bitbucket with your Atlassian account's email and an API token. A note on how
 * git keeps the token (Git Credential Manager may not keep it) stays open until read.
 */
export function BitbucketSignInDialog({ status, another = false, onCancel, onDone }: Props) {
  const [email, setEmail] = useState(another ? "" : (status?.account?.email ?? ""));
  const [token, setToken] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [signedIn, setSignedIn] = useState<BitbucketAccount | null>(null);
  const ready = email.trim() !== "" && token.trim() !== "";

  const signIn = async () => {
    if (running || !ready) return;
    setRunning(true);
    setError(null);
    try {
      const account = await signInToBitbucket(email, token);
      if (account.gitNote) {
        setSignedIn(account);
        setRunning(false);
      } else onDone(account);
    } catch (e) {
      setError(String(e));
      setRunning(false);
    }
  };

  if (signedIn) {
    return (
      <Dialog
        title={`Signed in to Bitbucket as ${signedIn.username || signedIn.email}`}
        onCancel={() => onDone(signedIn)}
        buttons={
          <Button kind="primary" onClick={() => onDone(signedIn)} autoFocus>
            Done
          </Button>
        }
      >
        <p>Tributary shows your pull requests and lists your repositories. One thing about pushing:</p>
        <p className="hint warning">{signedIn.gitNote}</p>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={another ? "Sign in to another Bitbucket account" : "Sign in to Bitbucket"}
      error={error}
      busy={running}
      onCancel={onCancel}
      buttons={
        <>
          <Button kind="secondary" onClick={onCancel} disabled={running}>
            Cancel
          </Button>
          <Button kind="primary" onClick={signIn} disabled={running || !ready}>
            {running ? "Checking…" : "Sign in"}
          </Button>
        </>
      }
    >
      {another ? (
        <p>
          Your other Bitbucket account stays signed in. Each repository uses the account that can push to it, and the status bar shows
          which, to switch. Git's credential helper keeps the token, not Tributary.
        </p>
      ) : (
        <p>
          With your sign-in, Tributary lists your repositories to clone and shows pull requests and their builds for private repositories
          too, and git uses it to push. Git's credential helper keeps it, not Tributary.
        </p>
      )}
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          void signIn();
        }}
      >
        <Field label="Atlassian account email">
          <input
            className="text-input"
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
            placeholder="you@example.com"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoFocus={!email}
            disabled={running}
          />
        </Field>
        <Field label="API token">
          <input
            className="text-input"
            type="password"
            value={token}
            onChange={(event) => {
              setToken(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            autoFocus={Boolean(email)}
            disabled={running}
          />
        </Field>
        <div className="hint">
          <Button type="button" kind="link" onClick={() => openInBrowser(NEW_BITBUCKET_TOKEN_URL)} data-url={NEW_BITBUCKET_TOKEN_URL}>
            Make an API token
          </Button>{" "}
          with “Create API token with scopes”, for Bitbucket, with these scopes:
          <ul className="token-scopes">
            {BITBUCKET_SCOPES.map((scope) => (
              <li key={scope}>
                <code>{scope}</code>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            kind="link"
            onClick={() => {
              void copyText(BITBUCKET_SCOPES.join("\n")).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy the scopes"}
          </Button>
        </div>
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
