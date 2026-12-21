import { useState } from "react";
import { signInToGitLab, signInToGitLabWithBrowser, type GitLabAccount, type GitLabStatus } from "../api";
import { openInBrowser } from "../lib/weblinks";
import { BrowserSignIn, TextField, cleanHost } from "./signIn/fields";
import { SignInDialog, useSignIn } from "./signIn/SignInDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

/** GitLab's page for making a token that can use the API and push. */
const newGitLabTokenUrl = (host: string) => `https://${host}/-/user_settings/personal_access_tokens?name=Tributary&scopes=api,write_repository`;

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
  const signIn = useSignIn();
  const server = cleanHost(host);

  const start = (how: "browser" | "token") => {
    if (!server || (how === "token" && !token.trim())) return;
    void signIn.run(
      how,
      () => (how === "browser" ? signInToGitLabWithBrowser(server) : signInToGitLab(server, token)),
      (account) => onDone(account, server),
    );
  };

  return (
    <SignInDialog
      title={another ? t("gitLabSignInDialog.signInToAnotherGitlabAccount") : t("gitLabSignInDialog.signInToGitlab")}
      intro={another ? t("gitLabSignInDialog.yourOtherGitlabAccountStaysSigned") : t("gitLabSignInDialog.withYourGitlabSignInTributary")}
      signIn={signIn}
      incomplete={!server || !token.trim()}
      onSignIn={() => start("token")}
      onCancel={onCancel}
      noHelper={Boolean(status && !status.canKeepToken)}
    >
      <TextField
        label={t("gitLabSignInDialog.server")}
        value={host}
        onChange={signIn.typed(setHost)}
        placeholder={t("gitLabSignInDialog.gitlabComOrYourCompanysLike")}
        disabled={signIn.busy}
      />
      {browser && (
        <BrowserSignIn
          signIn={signIn}
          label={t("gitLabSignInDialog.signInWithBrowser")}
          waiting={t("gitLabSignInDialog.waitingForTheBrowser")}
          hint={t("gitLabSignInDialog.withGitCredentialManager")}
          disabled={!server}
          onClick={() => start("browser")}
        />
      )}
      <TextField
        label={browser ? t("gitLabSignInDialog.orAPersonalAccessToken") : t("gitLabSignInDialog.personalAccessToken")}
        value={token}
        onChange={signIn.typed(setToken)}
        placeholder={t("gitLabSignInDialog.glpat")}
        secret
        autoFocus={!browser}
        disabled={signIn.busy}
      />
      <p className="hint">
        {tx("gitLabSignInDialog.linkWithTheApiAndWrite", {
          link: (
            <Button type="button" kind="link" onClick={() => server && openInBrowser(newGitLabTokenUrl(server))} disabled={!server} data-url={server ? newGitLabTokenUrl(server) : undefined}>
              {t("gitLabSignInDialog.makeATokenOnValue", { value: server || "GitLab" })}
            </Button>
          ),
        })}
      </p>
    </SignInDialog>
  );
}
