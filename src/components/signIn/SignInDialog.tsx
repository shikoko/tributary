import { useState, type ReactNode } from "react";
import { openInBrowser } from "../../lib/weblinks";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";

const CREDENTIAL_MANAGER_URL = "https://gh.io/gcm";

/** How a sign-in is running: in the browser, with what was typed, or not yet. */
export type Signing = "browser" | "token" | null;

/** A sign-in's state: whether it's running, and what went wrong. */
export interface SignIn {
  running: Signing;
  busy: boolean;
  error: string | null;
  /** Sign in `how` with `signIn`, then `done` with the account. Once at a time. */
  run: <A>(how: "browser" | "token", signIn: () => Promise<A>, done: (account: A) => void) => Promise<void>;
  /** A field's change: what it says now, and no error any more. */
  typed: (set: (value: string) => void) => (value: string) => void;
}

/** A sign-in's state, for a dialog that signs in to a site. */
export function useSignIn(): SignIn {
  const [running, setRunning] = useState<Signing>(null);
  const [error, setError] = useState<string | null>(null);
  return {
    running,
    busy: running !== null,
    error,
    run: async (how, signIn, done) => {
      if (running) return;
      setRunning(how);
      setError(null);
      try {
        done(await signIn());
      } catch (e) {
        setError(String(e));
        setRunning(null);
      }
    },
    typed: (set) => (value) => {
      set(value);
      setError(null);
    },
  };
}

interface Props {
  title: string;
  /** What signing in does, under the title. */
  intro: string;
  signIn: SignIn;
  /** Something to type is still empty, so it can't sign in yet. */
  incomplete: boolean;
  /** Sign in with what was typed. */
  onSignIn: () => void;
  onCancel: () => void;
  /** Git has no credential helper to keep the token: say how to get one. */
  noHelper: boolean;
  /** What comes before the form (GitHub's Sign in with browser). */
  above?: ReactNode;
  /** The form's fields, and what they need. */
  children: ReactNode;
  /**
   * Signed in, with something to read before the dialog closes (`body`), in place of the
   * form: the same dialog, with Done.
   */
  note?: { title: string; body: ReactNode; onDone: () => void } | null;
}

/**
 * Signing in to a site: its fields in a form, Sign in and Cancel, what went wrong, and a
 * warning when git has nowhere to keep the token. Each site's sign-in fills it with its own
 * fields (`GitHubSignInDialog`, `GitLabSignInDialog`, `ForgejoSignInDialog`,
 * `BitbucketSignInDialog`).
 */
export function SignInDialog({ title, intro, signIn, incomplete, onSignIn, onCancel, noHelper, above, children, note }: Props) {
  if (note) {
    return (
      <Dialog
        title={note.title}
        onCancel={note.onDone}
        buttons={
          <Button kind="primary" onClick={note.onDone} autoFocus>
            {t("common.done")}
          </Button>
        }
      >
        {note.body}
      </Dialog>
    );
  }
  return (
    <Dialog
      title={title}
      error={signIn.error}
      busy={signIn.busy}
      onCancel={onCancel}
      buttons={
        <>
          <Button kind="secondary" onClick={onCancel} disabled={signIn.busy}>
            {t("common.cancel")}
          </Button>
          <Button kind="primary" onClick={onSignIn} disabled={signIn.busy || incomplete}>
            {signIn.running === "token" ? t("common.checking") : t("common.signIn")}
          </Button>
        </>
      }
    >
      <p>{intro}</p>
      {above}
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSignIn();
        }}
      >
        {children}
        {noHelper && (
          <p className="hint warning">
            {tx("common.gitHasNoCredentialHelperInstall", {
              install: (
                <Button type="button" kind="link" onClick={() => openInBrowser(CREDENTIAL_MANAGER_URL)} data-url={CREDENTIAL_MANAGER_URL}>
                  {t("common.installGitCredentialManager")}
                </Button>
              ),
            })}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
