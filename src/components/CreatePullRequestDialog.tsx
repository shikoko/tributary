import { useEffect, useRef, useState } from "react";
import { createPullRequest, newRequestInfo, requestChanges, type Forge, type NewRequestInfo, type PullRequest, type RequestChanges } from "../api";
import { forgeSite, requestNoun, resuggest, suggestRequest, type RequestForm } from "../lib/pullRequests";
import { Dialog } from "./Dialog";
import { Loader } from "./Loader";
import { MarkdownField } from "./MarkdownField";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { t } from "../i18n";

interface Props {
  repoPath: string;
  /** The branch's name on the remote, and the local branch (if there is one). */
  branch: string;
  local: string | null;
  /** The local branch is the checked-out one, so it can be pushed from here. */
  checkedOut: boolean;
  /** The site's own page for opening it, when there is one. */
  browserUrl: string | null;
  onCancel: () => void;
  onCreated: (pr: PullRequest) => void;
  openUrl: (url: string) => void;
  /** Push the checked-out branch; resolves to whether it worked. */
  push: () => Promise<boolean>;
  /** Open Settings at the site's section, to sign in. */
  signIn: (forge: Forge) => void;
}

/** Whether the site can be asked for `owner`'s review: people, and teams except on GitLab and Bitbucket (not email addresses). */
function canAsk(owner: string, forge: NewRequestInfo["forge"]): boolean {
  return owner.startsWith("@") && ((forge !== "gitlab" && forge !== "bitbucket") || !owner.includes("/"));
}

/** What's suggested from the commits a request would bring in: their messages, and the owners of the files they change that the site can ask. */
function suggestFrom(branch: string, changes: Pick<RequestChanges, "commits" | "owners">, forge: Forge): RequestForm {
  return { ...suggestRequest(branch, changes.commits), reviewers: changes.owners.filter((owner) => canAsk(owner, forge)) };
}

const EMPTY: RequestForm = { title: "", body: "", reviewers: [] };

/**
 * Open a pull request (or a GitLab merge request) for a branch without leaving the app:
 * its title and description (suggested from its commits), the branch to merge it into,
 * and whether it's a draft. Without a token for the site, it's opened in the browser.
 * Picking another branch to merge into reads its commits again, and suggests again what
 * hasn't been changed.
 */
export function CreatePullRequestDialog({ repoPath, branch, local, checkedOut, browserUrl, onCancel, onCreated, openUrl, push, signIn }: Props) {
  const [info, setInfo] = useState<NewRequestInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Its title, description and the owners of the files it changes to ask for a review.
  const [form, setForm] = useState<RequestForm>(EMPTY);
  const { title, body, reviewers } = form;
  // What was suggested for them last, to tell what's been changed since.
  const suggested = useRef<RequestForm>(EMPTY);
  const [base, setBase] = useState("");
  // The branch to merge into picked last: only its commits count.
  const picked = useRef("");
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState(false);
  const [pushFirst, setPushFirst] = useState(true);
  const [running, setRunning] = useState<"push" | "create" | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Suggest the title, description and reviewers from `changes`, leaving any that have been changed. */
  const suggest = (changes: Pick<RequestChanges, "commits" | "owners">, forge: Forge) => {
    const was = suggested.current;
    const next = suggestFrom(branch, changes, forge);
    suggested.current = next;
    setForm((now) => resuggest(now, was, next, changes.owners));
  };

  /** Read what the request would bring into `into` instead, and suggest from that. */
  const readChanges = (found: Pick<NewRequestInfo, "remote" | "forge">, into: string) => {
    picked.current = into;
    setReading(true);
    requestChanges(repoPath, found.remote, branch, local, into)
      .then((changes) => {
        if (picked.current !== into) return;
        setReading(false);
        setInfo((now) => now && { ...now, ...changes });
        suggest(changes, found.forge);
      })
      .catch((e) => {
        if (picked.current !== into) return;
        setReading(false);
        setError(String(e));
      });
  };

  useEffect(() => {
    let current = true;
    newRequestInfo(repoPath, branch, local)
      .then((found) => {
        if (!current) return;
        setInfo(found);
        suggest(found, found.forge);
        const start = found.base !== null && found.base !== branch ? found.base : (found.bases.find((name) => name !== branch) ?? "");
        setBase(start);
        picked.current = start;
        // Its commits were read for the remote's default branch, when it has one.
        if (start && start !== found.base) readChanges(found, start);
      })
      .catch((e) => current && setLoadError(String(e)));
    return () => {
      current = false;
    };
    // Read once for the branch: picking another branch to merge into reads its commits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoPath, branch, local]);

  const pickBase = (name: string) => {
    setBase(name);
    setError(null);
    if (info) readChanges(info, name);
  };

  const change = (part: Partial<RequestForm>) => setForm((now) => ({ ...now, ...part }));

  const noun = requestNoun(info?.forge);
  const site = info ? forgeSite(info.forge, browserUrl ?? "") : "";
  const unpushed = info ? (info.onRemote ? info.unpushed : Math.max(info.unpushed, 1)) : 0;
  // A branch not on the remote yet can only be opened once it's pushed.
  const mustPush = Boolean(info && !info.onRemote);
  const willPush = Boolean(info && checkedOut && unpushed > 0 && (pushFirst || mustPush));
  const blocked = mustPush && !checkedOut;
  const canCreate = Boolean(info?.signedIn && title.trim() && base && base !== branch && !blocked && !reading && running === null);

  const create = async () => {
    if (!canCreate) return;
    setError(null);
    if (willPush) {
      setRunning("push");
      if (!(await push())) {
        setRunning(null);
        setError(t("createPullRequestDialog.couldntPushLocalSeeTheMessage", { local }));
        return;
      }
    }
    setRunning("create");
    try {
      onCreated(await createPullRequest(repoPath, { branch, base, title: title.trim(), body, draft, reviewers }));
    } catch (e) {
      setError(String(e));
      setRunning(null);
    }
  };

  const browserButton = browserUrl && (
    <Button kind="secondary" onClick={() => openUrl(browserUrl)} disabled={running !== null} data-url={browserUrl}>
      {t("createPullRequestDialog.openOnSiteInstead", { site })}
    </Button>
  );

  if (loadError) {
    return (
      <Dialog
        title={t("createPullRequestDialog.newPullRequest")}
        error={loadError}
        onCancel={onCancel}
        buttons={
          <>
            <Button kind="secondary" onClick={onCancel}>
              {t("common.close")}
            </Button>
            {browserUrl && (
              <Button kind="primary" onClick={() => openUrl(browserUrl)} data-url={browserUrl}>
                {t("createPullRequestDialog.openInTheBrowser")}
              </Button>
            )}
          </>
        }
      >
        <p>{t("createPullRequestDialog.couldntGetReadyToOpenIt")}</p>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={t("createPullRequestDialog.newNoun", { noun })}
      error={error}
      busy={running !== null}
      wide
      className="request-dialog"
      onCancel={onCancel}
      buttons={
        <>
          {browserButton}
          <span className="spacer" />
          <Button kind="secondary" onClick={onCancel} disabled={running !== null}>
            {t("common.cancel")}
          </Button>
          <Button kind="primary" onClick={() => void create()} disabled={!canCreate}>
            {running === "push" ? t("createPullRequestDialog.pushingLocal", { local }) : running === "create" ? t("createPullRequestDialog.opening") : `${willPush ? t("createPullRequestDialog.pushAndOpen") : t("common.open")} ${noun}`}
          </Button>
        </>
      }
    >
      {!info ? (
        <Loader size={56} title={t("createPullRequestDialog.readingItsCommits")} />
      ) : (
        <form
          className="dialog-form"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <div className="request-branches">
            <span className="request-branch mono" title={`${info.remote}/${branch}`}>
              {branch}
            </span>
            <span className="request-into">{t("createPullRequestDialog.into")}</span>
            <select className="text-input mono request-base" value={base} onChange={(event) => pickBase(event.target.value)} aria-label={t("createPullRequestDialog.theBranchToMergeItInto")}>
              {info.bases
                .filter((name) => name !== branch)
                .map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
            </select>
            {info.commits.length > 0 && <span className="request-commits">{t("count.commit", { count: info.commits.length })}</span>}
          </div>
          <Field label={t("createPullRequestDialog.title")}>
            <input className="text-input" value={title} onChange={(event) => change({ title: event.target.value })} autoFocus spellCheck />
          </Field>
          <Field label={t("common.description")}>
            <MarkdownField
              className="request-body"
              rows={8}
              value={body}
              onChange={(event) => change({ body: event.target.value })}
              placeholder={t("createPullRequestDialog.whatItChangesAndWhyHow")}
            />
          </Field>
          <label className="checkbox">
            <input type="checkbox" checked={draft} onChange={(event) => setDraft(event.target.checked)} />
            {t("createPullRequestDialog.draftNotReadyForReviewYet")}
          </label>
          {info.owners.length > 0 && (
            <div className="request-owners" role="group" aria-label={t("createPullRequestDialog.askForReviews")}>
              <span className="request-owners-label">{t("createPullRequestDialog.askTheOwnersOfTheFiles")}</span>
              <div className="request-owner-list">
                {info.owners.slice(0, 12).map((owner) => {
                  const askable = canAsk(owner, info.forge);
                  return (
                    <label
                      key={owner}
                      className="checkbox"
                      title={
                        askable
                          ? undefined
                          : owner.includes("/") && (info.forge === "gitlab" || info.forge === "bitbucket")
                            ? t("createPullRequestDialog.valueCantAskAGroup", { value: info.forge === "gitlab" ? "GitLab" : "Bitbucket" })
                            : t("createPullRequestDialog.onlyPeopleWithAnAccountCan")
                      }
                    >
                      <input
                        type="checkbox"
                        disabled={!askable}
                        checked={reviewers.includes(owner)}
                        onChange={(event) => {
                          const ask = event.target.checked;
                          setForm((now) => ({ ...now, reviewers: ask ? [...now.reviewers, owner] : now.reviewers.filter((name) => name !== owner) }));
                        }}
                      />
                      <span className="mono">{owner}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          {checkedOut && unpushed > 0 && (
            <label className="checkbox">
              <input type="checkbox" checked={pushFirst || mustPush} disabled={mustPush} onChange={(event) => setPushFirst(event.target.checked)} />
              {mustPush ? t("createPullRequestDialog.pushLocalToRemoteFirstIt", { local, remote: info.remote }) : t("createPullRequestDialog.pushLocalSNewcommitsFirst", { local, newCommits: t("count.newCommit", { count: unpushed }) })}
            </label>
          )}
          {!checkedOut && local && unpushed > 0 && (
            <p className="dialog-note-line">
              {mustPush
                ? t("createPullRequestDialog.localIsntOnRemoteYetCheck", { local, remote: info.remote })
                : t("createPullRequestDialog.commitsOfLocalArentPushedYet", { commits: t("count.commit", { count: unpushed }), local })}
            </p>
          )}
          {!info.signedIn && (
            <p className="dialog-note-line request-sign-in">
              {info.forge !== "gitlab" ? (
                <>
                  {t("createPullRequestDialog.toOpenItFromHereSign", { site })}{" "}
                  <Button type="button" kind="link" onClick={() => signIn(info.forge)}>
                    {t("createPullRequestDialog.signIn")}
                  </Button>
                </>
              ) : (
                t("createPullRequestDialog.gitHasNoTokenForThis")
              )}
            </p>
          )}
          <button type="submit" hidden />
        </form>
      )}
    </Dialog>
  );
}
