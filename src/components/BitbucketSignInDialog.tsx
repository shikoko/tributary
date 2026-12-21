import { useState } from "react";
import { signInToBitbucket, type BitbucketAccount, type BitbucketStatus } from "../api";
import { BITBUCKET_SCOPES, NEW_BITBUCKET_TOKEN_URL } from "../lib/bitbucket";
import { copyText } from "../lib/clipboard";
import { openInBrowser } from "../lib/weblinks";
import { TextField } from "./signIn/fields";
import { SignInDialog, useSignIn } from "./signIn/SignInDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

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
  const [copied, setCopied] = useState(false);
  const [signedIn, setSignedIn] = useState<BitbucketAccount | null>(null);
  const signIn = useSignIn();
  const ready = email.trim() !== "" && token.trim() !== "";

  const start = () => {
    if (!ready) return;
    void signIn.run(
      "token",
      () => signInToBitbucket(email, token),
      (account) => (account.gitNote ? setSignedIn(account) : onDone(account)),
    );
  };

  return (
    <SignInDialog
      title={another ? t("bitbucketSignInDialog.signInToAnotherBitbucketAccount") : t("bitbucketSignInDialog.signInToBitbucket")}
      intro={another ? t("bitbucketSignInDialog.yourOtherBitbucketAccountStaysSigned") : t("bitbucketSignInDialog.withYourSignInTributaryLists")}
      signIn={signIn}
      incomplete={!ready}
      onSignIn={start}
      onCancel={onCancel}
      noHelper={Boolean(status && !status.canKeepToken)}
      note={
        signedIn && {
          title: t("bitbucketSignInDialog.signedInToBitbucketAsValue", { value: signedIn.username || signedIn.email }),
          body: (
            <>
              <p>{t("bitbucketSignInDialog.tributaryShowsYourPullRequestsAnd")}</p>
              <p className="hint warning">{signedIn.gitNote}</p>
            </>
          ),
          onDone: () => onDone(signedIn),
        }
      }
    >
      <TextField
        label={t("bitbucketSignInDialog.atlassianAccountEmail")}
        type="email"
        value={email}
        onChange={signIn.typed(setEmail)}
        placeholder={t("common.youExampleCom")}
        autoFocus={!email}
        disabled={signIn.busy}
      />
      <TextField label={t("bitbucketSignInDialog.apiToken")} value={token} onChange={signIn.typed(setToken)} secret autoFocus={Boolean(email)} disabled={signIn.busy} />
      <div className="hint">
        {tx("bitbucketSignInDialog.linkWithCreateApiToken", {
          link: (
            <Button type="button" kind="link" onClick={() => openInBrowser(NEW_BITBUCKET_TOKEN_URL)} data-url={NEW_BITBUCKET_TOKEN_URL}>
              {t("bitbucketSignInDialog.makeAnApiToken")}
            </Button>
          ),
        })}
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
          {copied ? t("common.copied") : t("bitbucketSignInDialog.copyTheScopes")}
        </Button>
      </div>
    </SignInDialog>
  );
}
