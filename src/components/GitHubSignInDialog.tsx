import { useState } from "react";
import { signInToGitHub, signInToGitHubWithBrowser, type GitHubAccount, type GitHubStatus } from "../api";
import { openInBrowser } from "../lib/weblinks";
import { BrowserSignIn, TextField } from "./signIn/fields";
import { SignInDialog, useSignIn } from "./signIn/SignInDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

/** GitHub's page for making a classic token that can read and push private repositories. */
const NEW_TOKEN_URL = "https://github.com/settings/tokens/new?description=Tributary&scopes=repo";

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
  const signIn = useSignIn();

  const start = (how: "browser" | "token") => {
    if (how === "token" && !token.trim()) return;
    void signIn.run(how, () => (how === "browser" ? signInToGitHubWithBrowser() : signInToGitHub(token)), onDone);
  };

  return (
    <SignInDialog
      title={another ? t("gitHubSignInDialog.signInToAnotherGithubAccount") : t("gitHubSignInDialog.signInToGithub")}
      intro={another ? t("gitHubSignInDialog.yourOtherGithubAccountStaysSigned") : t("gitHubSignInDialog.withYourGithubSignInTributary")}
      signIn={signIn}
      incomplete={!token.trim()}
      onSignIn={() => start("token")}
      onCancel={onCancel}
      noHelper={Boolean(status && !status.canKeepToken)}
      above={
        browser && (
          <BrowserSignIn
            signIn={signIn}
            label={t("gitHubSignInDialog.signInWithBrowser")}
            waiting={t("gitHubSignInDialog.waitingForTheBrowser")}
            hint={t("gitHubSignInDialog.withGitCredentialManager")}
            onClick={() => start("browser")}
          />
        )
      }
    >
      <TextField
        label={browser ? t("gitHubSignInDialog.orAPersonalAccessToken") : t("gitHubSignInDialog.personalAccessToken")}
        value={token}
        onChange={signIn.typed(setToken)}
        placeholder={t("gitHubSignInDialog.ghpOrGithubPat")}
        secret
        autoFocus={!browser}
        disabled={signIn.busy}
      />
      <p className="hint">
        {tx("gitHubSignInDialog.linkWithTheRepoScope", {
          link: (
            <Button type="button" kind="link" onClick={() => openInBrowser(NEW_TOKEN_URL)} data-url={NEW_TOKEN_URL}>
              {t("gitHubSignInDialog.makeATokenOnGithub")}
            </Button>
          ),
        })}
      </p>
    </SignInDialog>
  );
}
