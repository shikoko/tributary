import { useState } from "react";
import { CODEBERG, forgejoName, GITLAB_COM, type Accounts, type Forge } from "../app/useAccounts";
import { Avatar } from "./Avatar";
import { ContextMenu } from "./ContextMenu";
import { UserIcon, WarningIcon } from "./Icons";

interface Props {
  accounts: Accounts;
  onSignIn: (forge: Forge, host?: string) => void;
}

interface Chip {
  forge: Forge;
  /** The Forgejo server, for one. */
  host?: string;
  name: string;
  login: string | null;
  fullName: string | null;
  picture: string | null;
  checking: boolean;
  rejected: boolean;
}

/**
 * Who you're signed in as on GitHub, GitLab, Bitbucket, Codeberg and the other Forgejo
 * servers you signed in to, one chip each: a click on a signed-in one offers signing in as someone else
 * or signing out, on a signed-out one signing in.
 */
export function AccountChips({ accounts, onSignIn }: Props) {
  const [menu, setMenu] = useState<{ chip: Chip; x: number; y: number } | null>(null);
  const { github, gitlab, bitbucket, forgejo } = accounts;
  const gitlabName = gitlab.host === GITLAB_COM ? "GitLab" : gitlab.host;
  const chips: Chip[] = [
    {
      forge: "github",
      name: "GitHub",
      login: github.status?.account?.login ?? null,
      fullName: github.status?.account?.name ?? null,
      picture: github.status?.account?.picture ?? null,
      checking: !github.status && !github.error,
      rejected: Boolean(github.status?.tokenRejected),
    },
    {
      forge: "gitlab",
      name: gitlabName,
      login: gitlab.status?.account?.username ?? null,
      fullName: gitlab.status?.account?.name ?? null,
      picture: gitlab.status?.account?.picture ?? null,
      checking: !gitlab.status && !gitlab.error,
      rejected: Boolean(gitlab.status?.tokenRejected),
    },
    {
      forge: "bitbucket",
      name: "Bitbucket",
      login: bitbucket.status?.account?.username ?? null,
      fullName: bitbucket.status?.account?.name ?? null,
      picture: bitbucket.status?.account?.picture ?? null,
      checking: !bitbucket.status && !bitbucket.error,
      rejected: Boolean(bitbucket.status?.tokenRejected),
    },
    // Codeberg, to sign in to; the other servers once you have.
    ...forgejo.servers
      .filter((server) => server.host === CODEBERG || server.status?.account || server.status?.tokenRejected)
      .map((server) => ({
        forge: "forgejo" as const,
        host: server.host,
        name: forgejoName(server.host),
        login: server.status?.account?.username ?? null,
        fullName: server.status?.account?.name ?? null,
        picture: server.status?.account?.picture ?? null,
        checking: !server.status && !server.error,
        rejected: Boolean(server.status?.tokenRejected),
      })),
  ];
  return (
    <div className="account-chips">
      {chips.map((chip) =>
        chip.login ? (
          <button
            key={`${chip.forge}:${chip.host ?? ""}`}
            className="account-chip on"
            title={`Signed in to ${chip.name} as ${chip.login}${chip.fullName ? ` (${chip.fullName})` : ""}`}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setMenu({ chip, x: rect.left, y: rect.bottom + 4 });
            }}
          >
            {chip.picture ? <img className="account-picture" src={chip.picture} alt="" /> : <Avatar name={chip.fullName || chip.login} email="" size={20} />}
            <span>{chip.name}</span>
            <span className="account-login">@{chip.login}</span>
          </button>
        ) : (
          <button
            key={`${chip.forge}:${chip.host ?? ""}`}
            className={`account-chip${chip.rejected ? " rejected" : ""}`}
            onClick={() => onSignIn(chip.forge, chip.host)}
            disabled={chip.checking}
          >
            {chip.rejected ? <WarningIcon size={13} /> : <UserIcon size={13} />}
            <span>{chip.checking ? `${chip.name}…` : chip.rejected ? `Sign in to ${chip.name} again` : `Sign in to ${chip.name}`}</span>
          </button>
        ),
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: "Sign in as someone else…", icon: <UserIcon />, onSelect: () => onSignIn(menu.chip.forge, menu.chip.host) },
            {
              label: `Sign out of ${menu.chip.name}`,
              danger: true,
              separated: true,
              detail: "Git forgets the token too, so it asks again when you push",
              onSelect: () => accounts.signOut(menu.chip.forge, menu.chip.host),
            },
          ]}
        />
      )}
    </div>
  );
}
