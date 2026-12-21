import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { answerGitPrompt, onGitPrompt, onGitPromptClosed, type GitPrompt, type GitQuestion } from "../api";
import { account, answerFor, canAnswer, fieldsFor, keyName, withPrompt, withoutPrompt } from "../lib/gitPrompts";
import { Dialog } from "./Dialog";
import { EyeIcon, EyeOffIcon, GlobeIcon, KeyIcon, LockIcon } from "./Icons";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { t } from "../i18n";
import { tx } from "../i18n/rich";
import { keepFailure } from "../lib/problems";

/**
 * Asks what git needs for something someone started (a push, a pull): an SSH key's
 * passphrase, a user name and password, or whether to trust a server it hasn't connected to
 * before. One question at a time, the oldest first; one whose command ended closes by itself.
 * What's typed goes to git and isn't kept here.
 */
export function GitPrompts() {
  const [prompts, setPrompts] = useState<GitPrompt[]>([]);
  useEffect(() => {
    const stops = [onGitPrompt((prompt) => setPrompts((waiting) => withPrompt(waiting, prompt))), onGitPromptClosed((id) => setPrompts((waiting) => withoutPrompt(waiting, id)))];
    return () => {
      for (const stop of stops) void stop.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);
  const prompt = prompts[0];
  if (!prompt) return null;
  const done = (answer: Parameters<typeof answerGitPrompt>[1]) => {
    setPrompts((waiting) => withoutPrompt(waiting, prompt.id));
    void answerGitPrompt(prompt.id, answer).catch(keepFailure("answering git's question"));
  };
  // A fresh window for each question, so nothing typed for one shows in the next.
  return <GitPromptDialog key={prompt.id} prompt={prompt} onAnswer={done} />;
}

interface Props {
  prompt: GitPrompt;
  /** What was typed, or null when it was cancelled. */
  onAnswer: (answer: Parameters<typeof answerGitPrompt>[1]) => void;
}

/** The window for one question. */
export function GitPromptDialog({ prompt, onAnswer }: Props) {
  const { question, again } = prompt;
  const [user, setUser] = useState("");
  const [secret, setSecret] = useState("");
  const [shown, setShown] = useState(false);
  const fields = fieldsFor(question);
  const ready = canAnswer(question, user, secret);
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (ready) onAnswer(answerFor(question, user, secret));
  };
  const words = wordsFor(question);

  const secretInput = (
    <span className="git-prompt-secret">
      <input
        className="text-input"
        type={shown ? "text" : "password"}
        value={secret}
        onChange={(event) => setSecret(event.target.value)}
        autoFocus={fields === "secret"}
        aria-label={words.field}
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-invalid={again || undefined}
      />
      <Button kind="icon" type="button" className="git-prompt-show" onClick={() => setShown(!shown)} aria-label={shown ? t("gitPromptDialog.hideWhatsTyped") : t("gitPromptDialog.showWhatsTyped")} title={shown ? t("gitPromptDialog.hideWhatsTyped") : t("gitPromptDialog.showWhatsTyped")} aria-pressed={shown}>
        {shown ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
      </Button>
    </span>
  );

  return (
    <Dialog
      title={words.title}
      className="git-prompt"
      onCancel={() => onAnswer(null)}
      buttons={
        question.kind === "touch" ? (
          <Button kind="secondary" onClick={() => onAnswer(null)} autoFocus>
            {t("gitPromptDialog.hide")}
          </Button>
        ) : (
          <>
            <Button kind="secondary" onClick={() => onAnswer(null)} autoFocus={fields === "none"}>
              {question.kind === "confirm" ? t("gitPromptDialog.no") : t("common.cancel")}
            </Button>
            <Button kind="primary" onClick={() => submit()} disabled={!ready}>
              {words.confirm}
            </Button>
          </>
        )
      }
    >
      <div className="git-prompt-lede">
        <span className="git-prompt-icon" aria-hidden="true">
          {words.icon}
        </span>
        <p>{words.lede}</p>
      </div>
      {question.kind === "newHost" && question.fingerprint && (
        <div className="git-prompt-fingerprint">
          {question.keyType && <span className="muted">{question.keyType}</span>}
          <span>{question.fingerprint}</span>
        </div>
      )}
      {(question.kind === "confirm" || question.kind === "other") && <pre className="git-prompt-asked">{question.text}</pre>}
      {fields !== "none" && (
        <form className="dialog-form" onSubmit={submit}>
          {fields === "nameAndSecret" && (
            <Field label={t("gitPromptDialog.userName")}>
              <input className="text-input" value={user} onChange={(event) => setUser(event.target.value)} autoFocus autoComplete="username" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
            </Field>
          )}
          {/* A block rather than a label: it holds the show button too. */}
          <Field label={words.field} group>
            {secretInput}
          </Field>
          {/* Enter sends it, from either field. */}
          <button type="submit" hidden />
        </form>
      )}
      {again && <p className="git-prompt-wrong">{question.kind === "passphrase" ? t("gitPromptDialog.thatPassphraseDidntWork") : t("gitPromptDialog.thatDidntWorkTryAgain")}</p>}
      {words.note && (
        <p className="git-prompt-note">
          {fields !== "none" && <LockIcon size={12} />}
          <span>{words.note}</span>
        </p>
      )}
    </Dialog>
  );
}

interface Words {
  title: string;
  lede: ReactNode;
  icon: ReactNode;
  /** The secret field's label. */
  field?: string;
  /** The button that answers. */
  confirm: string;
  /** What happens to the answer. */
  note?: string;
}

function wordsFor(question: GitQuestion): Words {
  const kept = t("gitPromptDialog.usedOnlyForWhatsRunningNow");
  switch (question.kind) {
    case "passphrase": {
      const key = keyName(question.key);
      return {
        title: t("gitPromptDialog.unlockYourSshKey"),
        lede: key ? tx("gitPromptDialog.gitNeedsThePassphraseForYourKey", { key: <b>{key}</b> }) : t("gitPromptDialog.gitNeedsThePassphraseForYourSshKey"),
        icon: <KeyIcon size={18} />,
        field: t("gitPromptDialog.passphrase"),
        confirm: t("gitPromptDialog.unlock"),
        note: kept,
      };
    }
    case "signIn":
      return {
        title: t("gitPromptDialog.signInToHost", { host: question.host }),
        lede: tx("gitPromptDialog.gitNeedsYourUserNameAndPassword", { host: <b>{question.host}</b> }),
        icon: <LockIcon size={18} />,
        field: t("gitPromptDialog.passwordOrToken"),
        confirm: t("common.signIn"),
        note: t("gitPromptDialog.usedOnlyForWhatsRunningNowThem"),
      };
    case "password":
      return {
        title: t("gitPromptDialog.signInToHost", { host: question.host }),
        lede: tx("gitPromptDialog.gitNeedsThePasswordForAccount", { account: <b>{account(question)}</b> }),
        icon: <LockIcon size={18} />,
        field: t("gitPromptDialog.password"),
        confirm: t("common.signIn"),
        note: kept,
      };
    case "newHost":
      return {
        title: t("gitPromptDialog.connectToHost", { host: question.host }),
        lede: tx("gitPromptDialog.thisComputerHasntConnectedToHost", { host: <b>{question.host}</b>, site: question.host }),
        icon: <GlobeIcon size={18} />,
        confirm: t("gitPromptDialog.connect"),
        note: t("gitPromptDialog.onceYouConnectItsRemembered"),
      };
    case "touch":
      return {
        title: t("gitPromptDialog.touchYourSecurityKey"),
        lede: question.text,
        icon: <KeyIcon size={18} />,
        confirm: t("gitPromptDialog.hide"),
        note: t("gitPromptDialog.thisClosesByItselfOnceYou"),
      };
    case "confirm":
      return {
        title: t("gitPromptDialog.sshAsks"),
        lede: t("gitPromptDialog.answerWhatSshAsksBelow"),
        icon: <KeyIcon size={18} />,
        confirm: t("gitPromptDialog.yes"),
      };
    case "other":
      return {
        title: t("gitPromptDialog.gitNeedsAnAnswer"),
        lede: t("gitPromptDialog.answerWhatGitAsksBelow"),
        icon: <LockIcon size={18} />,
        field: t("gitPromptDialog.answer"),
        confirm: t("gitPromptDialog.continue"),
        note: kept,
      };
  }
}
