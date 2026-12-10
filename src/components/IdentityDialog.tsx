import { useEffect, useMemo, useState } from "react";
import { signingKeys, sshKeys, type SigningKey, type SigningMode, type SshKey } from "../api";
import { siteName, type SignedInAccount } from "../app/useAccounts";
import { identityProblem, keyName, type Identity, type IdentityAccount } from "../lib/identities";
import { Dialog } from "./Dialog";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";

interface Props {
  /** The identity to change, or a new one (filled in from a repository, perhaps). */
  identity: Identity;
  isNew: boolean;
  /** Your other identities (no two can have the same name). */
  others: Identity[];
  /** Your accounts, site by site, to choose from. */
  signedIn: SignedInAccount[];
  /** A new identity is used in this repository once it's saved. */
  repoName?: string | null;
  onSave: (identity: Identity) => void;
  onRemove?: () => void;
  onCancel: () => void;
}

/** One site's accounts, and the identity's there. */
interface SiteChoice {
  key: string;
  name: string;
  accounts: IdentityAccount[];
}

/** The sites you're signed in to (and those the identity has an account on), each with its accounts. */
function siteChoices(signedIn: SignedInAccount[], identity: Identity): SiteChoice[] {
  const sites = new Map<string, SiteChoice>();
  const add = (account: IdentityAccount) => {
    const key = `${account.forge} ${account.host.toLowerCase()}`;
    const site = sites.get(key) ?? { key, name: siteName(account.forge, account.host), accounts: [] };
    if (!site.accounts.some((one) => one.user.toLowerCase() === account.user.toLowerCase())) site.accounts.push(account);
    sites.set(key, site);
  };
  for (const { forge, host, user, login } of signedIn) add({ forge, host, user, login });
  for (const account of identity.accounts) add(account);
  return [...sites.values()];
}

/** The signing select's value: "usual", "off", "gpg:" (GPG's key for the email), "gpg:<id>" or "ssh:<file>". */
const signingValue = (identity: Identity) =>
  identity.signing === "usual" || identity.signing === "off" ? identity.signing : `${identity.signing}:${identity.signingKey ?? ""}`;

function fromSigningValue(value: string): { signing: SigningMode; signingKey: string | null } {
  if (value === "usual" || value === "off") return { signing: value, signingKey: null };
  const [mode, ...key] = value.split(":");
  return { signing: mode as SigningMode, signingKey: key.join(":") || null };
}

/**
 * Making or changing an identity: what it's called, the name and email on commits, how
 * they're signed, the SSH key pushes use, and the account on each site.
 */
export function IdentityDialog({ identity: start, isNew, others, signedIn, repoName, onSave, onRemove, onCancel }: Props) {
  const [identity, setIdentity] = useState(start);
  const [keys, setKeys] = useState<{ signing: SigningKey[]; ssh: SshKey[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([signingKeys().catch(() => []), sshKeys().catch(() => [])]).then(([signing, ssh]) => {
      if (!live) return;
      setKeys({ signing, ssh });
      // A key read from a repository's settings is written as git takes it (forward slashes): the listed one.
      const same = (file: string) => file.replace(/\\/g, "/").toLowerCase();
      setIdentity((now) => {
        const listed = now.sshKey ? ssh.find((key) => same(key.path) === same(now.sshKey!)) : undefined;
        return listed && listed.path !== now.sshKey ? { ...now, sshKey: listed.path } : now;
      });
    });
    return () => {
      live = false;
    };
  }, []);
  const change = (part: Partial<Identity>) => {
    setIdentity((now) => ({ ...now, ...part }));
    setProblem(null);
  };
  const sites = useMemo(() => siteChoices(signedIn, start), [signedIn, start]);
  const save = () => {
    const found = identityProblem(identity, others);
    if (found) {
      setProblem(found);
      return;
    }
    onSave({ ...identity, label: identity.label.trim(), name: identity.name.trim(), email: identity.email.trim() });
  };

  const gpgKeys = keys?.signing.filter((key) => key.format === "gpg") ?? [];
  const sshSigning = keys?.signing.filter((key) => key.format === "ssh") ?? [];
  const signing = signingValue(identity);
  const signingListed =
    signing === "usual" || signing === "off" || signing === "gpg:" || [...gpgKeys, ...sshSigning].some((key) => `${key.format}:${key.id}` === signing);
  const pushKeyListed = !identity.sshKey || keys?.ssh.some((key) => key.path === identity.sshKey);
  const title = isNew ? "New identity" : "Edit identity";

  return (
    <Dialog
      title={title}
      className="identity-dialog"
      error={problem}
      onCancel={onCancel}
      buttons={
        <>
          {onRemove && (
            <>
              <Button kind="danger" onClick={onRemove}>
                Remove
              </Button>
              <span className="spacer" />
            </>
          )}
          <Button kind="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button kind="primary" onClick={save}>
            {isNew && repoName ? `Save and use in ${repoName}` : "Save"}
          </Button>
        </>
      }
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Field label="Identity name">
          <input
            className="text-input identity-input"
            value={identity.label}
            placeholder="Like Work or Personal"
            onChange={(event) => change({ label: event.target.value })}
            autoFocus={isNew}
            spellCheck={false}
          />
        </Field>
        <div className="identity-pair">
          <Field label="Name on commits">
            <input className="text-input identity-input" value={identity.name} placeholder="Your name" onChange={(event) => change({ name: event.target.value })} spellCheck={false} />
          </Field>
          <Field label="Email on commits">
            <input
              className="text-input identity-input"
              value={identity.email}
              placeholder="you@example.com"
              onChange={(event) => change({ email: event.target.value })}
              spellCheck={false}
              autoCapitalize="off"
            />
          </Field>
        </div>
        <Field label="Sign commits">
          <select className="settings-select identity-select" value={signing} onChange={(event) => change(fromSigningValue(event.target.value))} disabled={keys === null}>
            <option value="usual">As git is set up everywhere</option>
            <option value="off">Don't sign them</option>
            <option value="gpg:">With GPG, using the key for this email</option>
            {gpgKeys.map((key) => (
              <option key={key.id} value={`gpg:${key.id}`}>
                With the GPG key {key.id} ({key.label})
              </option>
            ))}
            {sshSigning.map((key) => (
              <option key={key.id} value={`ssh:${key.id}`}>
                With the SSH key {keyName(key.id)}
              </option>
            ))}
            {!signingListed && (
              <option value={signing}>
                With the {identity.signing === "gpg" ? "GPG" : "SSH"} key {identity.signing === "ssh" ? keyName(identity.signingKey ?? "") : identity.signingKey} (not found on this
                computer)
              </option>
            )}
          </select>
        </Field>
        <Field label="SSH key for pushing">
          <select className="settings-select identity-select" value={identity.sshKey ?? ""} onChange={(event) => change({ sshKey: event.target.value || null })} disabled={keys === null}>
            <option value="">As SSH is set up on this computer</option>
            {keys?.ssh.map((key) => (
              <option key={key.path} value={key.path}>
                {key.name}
                {key.comment ? ` (${key.comment})` : ""}
              </option>
            ))}
            {!pushKeyListed && identity.sshKey && <option value={identity.sshKey}>{keyName(identity.sshKey)} (not found on this computer)</option>}
          </select>
          <span className="hint">Used when a repository's address starts with git@, like git@github.com:owner/repository.git.</span>
        </Field>
        {sites.length === 0 ? (
          <p className="hint">To choose which account pushes, sign in to GitHub, GitLab, Bitbucket or Codeberg in Settings first.</p>
        ) : (
          <>
            <p className="hint identity-accounts-hint">Which account to use on each site. Only accounts you're signed in to are listed.</p>
            <div className="identity-pair">
              {sites.map((site) => {
                const chosen = identity.accounts.find((account) => `${account.forge} ${account.host.toLowerCase()}` === site.key);
                return (
                  <Field key={site.key} label={`${site.name} account`}>
                    <select
                      className="settings-select identity-select"
                      value={chosen?.user ?? ""}
                      onChange={(event) => {
                        const others = identity.accounts.filter((account) => account !== chosen);
                        const picked = site.accounts.find((account) => account.user === event.target.value);
                        change({ accounts: picked ? [...others, picked] : others });
                      }}
                    >
                      <option value="">Not set</option>
                      {site.accounts.map((account) => (
                        <option key={account.user} value={account.user}>
                          {account.login}
                        </option>
                      ))}
                    </select>
                  </Field>
                );
              })}
            </div>
          </>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
