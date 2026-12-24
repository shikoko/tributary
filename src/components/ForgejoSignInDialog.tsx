import { useState } from "react";
import { signInToForgejo, type ForgejoAccount, type ForgejoStatus } from "../api";
import { forgejoName } from "../app/useAccounts";
import { openInBrowser } from "../lib/weblinks";
import { TextField, cleanHost } from "./signIn/fields";
import { SignInDialog, useSignIn } from "./signIn/SignInDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

/** The server's page for making an access token. */
const newForgejoTokenUrl = (host: string) => `https://${host}/user/settings/applications`;

interface Props {
  /** The server to sign in to, or "" for one to type. */
  host: string;
  status: ForgejoStatus | null;
  /** You're signed in to another account there already, which stays signed in. */
  another?: boolean;
  onCancel: () => void;
  onDone: (account: ForgejoAccount, host: string) => void;
}

/** Sign in to Codeberg, or another server running Forgejo or Gitea, with an access token. */
export function ForgejoSignInDialog({ host: startHost, status, another = false, onCancel, onDone }: Props) {
  const [host, setHost] = useState(startHost);
  const [token, setToken] = useState("");
  const signIn = useSignIn();
  const server = cleanHost(host);
  // A server already chosen: its name in the title, and no field to change it.
  const fixed = startHost !== "";
  const name = forgejoName(startHost);

  const start = () => {
    if (!server || !token.trim()) return;
    void signIn.run(
      "token",
      () => signInToForgejo(server, token),
      (account) => onDone(account, server),
    );
  };

  return (
    <SignInDialog
      title={
        fixed
          ? another
            ? t("forgejoSignInDialog.signInToAnotherForgejonameAccount", { forgejoName: name })
            : t("forgejoSignInDialog.signInToForgejoname", { forgejoName: name })
          : t("forgejoSignInDialog.signInToAForgejoServer")
      }
      intro={another && fixed ? t("forgejoSignInDialog.yourOtherForgejonameAccountStaysSigned", { forgejoName: name }) : t("forgejoSignInDialog.withYourSignInTributaryLists")}
      signIn={signIn}
      incomplete={!server || !token.trim()}
      onSignIn={start}
      onCancel={onCancel}
      noHelper={Boolean(status && !status.canKeepToken)}
    >
      {!fixed && (
        <TextField
          label={t("forgejoSignInDialog.server")}
          value={host}
          onChange={signIn.typed(setHost)}
          placeholder={t("forgejoSignInDialog.likeGitExampleOrg")}
          autoFocus
          disabled={signIn.busy}
        />
      )}
      <TextField label={t("forgejoSignInDialog.accessToken")} value={token} onChange={signIn.typed(setToken)} secret autoFocus={fixed} disabled={signIn.busy} />
      <p className="hint">
        {tx("forgejoSignInDialog.linkWithReadAndWrite", {
          link: (
            <Button type="button" kind="link" onClick={() => server && openInBrowser(newForgejoTokenUrl(server))} disabled={!server} data-url={server ? newForgejoTokenUrl(server) : undefined}>
              {t("forgejoSignInDialog.makeATokenOnValue", { value: server ? forgejoName(server) : t("forgejoSignInDialog.theServer") })}
            </Button>
          ),
        })}
      </p>
    </SignInDialog>
  );
}
