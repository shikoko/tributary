import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { checkLog, rerunJob, type Forge } from "../api";
import type { CheckLog, CheckState } from "../api/generated";
import { copyText } from "../lib/clipboard";
import { checkName, forgeSite, formatElapsed, whyTitle } from "../lib/pullRequests";
import { forgeOfPage, SITES } from "../lib/sites";
import { stepState } from "../lib/runGraph";
import { Dialog } from "./Dialog";
import { Loader } from "./Loader";
import { RunStateIcon } from "./RunStateIcon";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { whileCurrent } from "../lib/whileCurrent";

/** A failed or cancelled check to say why of: its name, its page, and what it's part of. */
export interface WhyCheck {
  name: string;
  url: string;
  /** Whether it failed or was cancelled (failed, when it isn't said). */
  state?: CheckState | null;
  /** Why it stopped, when it was cancelled without anyone cancelling it: no machine was free. */
  why?: string | null;
  /** Its workflow (or GitLab stage), and what started it, like "on push to main". */
  workflow?: string | null;
  trigger?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
}

/**
 * Opens the window saying why a check failed or was cancelled, where one can: its rows in a
 * commit's details, a pull request's view and the checks view open it for a failed or
 * cancelled check instead of its page, so its job can be run again from there.
 */
export const CheckWhyContext = createContext<((check: WhyCheck) => void) | null>(null);

export function useCheckWhy() {
  return useContext(CheckWhyContext);
}


/** How long it ran, from its times, in words. */
function took(check: WhyCheck): string | null {
  if (!check.startedAt || !check.finishedAt) return null;
  const ms = Date.parse(check.finishedAt) - Date.parse(check.startedAt);
  return Number.isFinite(ms) && ms >= 0 ? formatElapsed(ms) : null;
}

/**
 * Why a check failed or was cancelled: its job's steps, the one it stopped at marked, and the
 * end of that step's log, scrolled to its end, with its errors in red. Copy the lines, open
 * the job's page, or run the job again.
 */
export function CheckWhy({ repoPath, forge: repoForge, check, openUrl, notify, onClose }: { repoPath: string; forge: Forge | null; check: WhyCheck; openUrl: (url: string) => void; notify: (text: string) => void; onClose: () => void }) {
  const [log, setLog] = useState<CheckLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lines = useRef<HTMLDivElement>(null);
  // The site its page is on, or the repository's when that's on a server of its own (a studio's GitLab or Forgejo).
  const forge = forgeOfPage(check.url) ?? repoForge ?? "gitlab";
  const site = forgeSite(forge, check.url);
  const name = checkName(check.name);
  const cancelled = check.state === "cancelled";
  // Why it can't be run again from here: signed out, or the site can't be asked to (an older Forgejo server).
  const cantRerun = log && !log.canRerun ? t(log.signedIn ? "failed.cantRunSitesJobAgainYet" : "checkWhy.signInToSiteToRun", { site }) : undefined;

  useEffect(() => {
    return whileCurrent(checkLog(repoPath, check.url), (found) => setLog(found), (reason) => setError(String(reason)));
  }, [repoPath, check.url]);

  // Where it failed is at the end: start there.
  useLayoutEffect(() => {
    if (lines.current) lines.current.scrollTop = lines.current.scrollHeight;
  }, [log]);

  const rerun = async () => {
    setBusy(true);
    try {
      notify(`${await rerunJob(repoPath, check.url)}: ${name}`);
      onClose();
    } catch (reason) {
      setError(String(reason));
      setBusy(false);
    }
  };

  const failedAt = log?.step ? log.steps.findIndex((step) => step.name === log.step) : -1;
  const said = [[check.workflow, check.trigger].filter(Boolean).join(", "), took(check) && t("checkWhy.afterTook", { took: took(check) }), failedAt >= 0 && t("checkWhy.atStepCountOfStepcount", { count: failedAt + 1, stepCount: log!.steps.length }), cancelled && check.why].filter(Boolean).join(" · ");

  return (
    <Dialog
      title={whyTitle(name, check.state)}
      className="check-why"
      wide
      closable
      error={error}
      busy={busy}
      onCancel={onClose}
      buttons={
        <>
          <Button kind="secondary" disabled={!log || log.lines.length === 0} onClick={() => log && copyText(log.lines.map((line) => line.text).join("\n")).then(() => notify(t("checkWhy.copiedTheLog")))}>
            {t("checkWhy.copyLog")}
          </Button>
          <Button kind="secondary" onClick={() => openUrl(check.url)} data-url={check.url}>
            {t("common.openOnSite", { site })}
          </Button>
          <Button kind="primary" disabled={busy || !log?.canRerun} onClick={rerun} title={cantRerun}>
            {busy ? t("common.asking") : SITES[forge].steps ? t("checkWhy.runPipelineAgain") : t("checkWhy.reRunJob")}
          </Button>
        </>
      }
    >
      {said && <p className="check-why-said">{said}</p>}
      {!log && !error ? (
        <Loader title={t("checkWhy.gettingTheLog")} size={64} inline />
      ) : log ? (
        <>
          {log.steps.length > 0 && (
            <ol className="check-why-steps" aria-label={t("checkWhy.itsSteps")}>
              {log.steps.map((step, index) => (
                <li key={`${step.name}-${index}`} className={`${stepState(step.state, cancelled)}${index === failedAt ? " failed-here" : ""}`}>
                  <RunStateIcon state={stepState(step.state, cancelled)} size={13} />
                  <span className="chip-text">{step.name}</span>
                </li>
              ))}
            </ol>
          )}
          {log.lines.length > 0 && (
            <div ref={lines} className="check-why-log" role="log" tabIndex={0} aria-label={log.step ? t("checkWhy.theEndOfTheLogOf", { step: log.step }) : t("checkWhy.theEndOfTheLog")}>
              {log.cut && <div className="check-why-cut">{t("checkWhy.theLinesBeforeTheseAreOn", { site })}</div>}
              {log.lines.map((line, index) => (
                <div key={index} className={`check-why-line ${line.kind}`}>
                  {line.text || " "}
                </div>
              ))}
            </div>
          )}
          {log.missing && <p className="check-why-missing">{log.missing}</p>}
        </>
      ) : null}
    </Dialog>
  );
}

/** "Why?", on a failed or cancelled check's row: the row opens the window saying why (CheckWhy). */
export function WhyChip() {
  return (
    <span className="check-why-chip" aria-hidden>
      <span className="chip-text">{t("checkWhy.why")}</span>
    </span>
  );
}
