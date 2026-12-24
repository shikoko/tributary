// A pull request's status card (whether it can be merged, what its reviewers said, its
// checks) and the chips for the branches it's from and into, in PullRequestView.
import { useEffect, useState, type ReactNode } from "react";
import { type RequestCheck, type RequestDetails } from "../api";
import { copyText } from "../lib/clipboard";
import { riverWords } from "../lib/checkSummary";
import { anyRunning, describeReviews, forgeSite, requestChecksUrl } from "../lib/pullRequests";
import { SITES } from "../lib/sites";
import { useNow } from "../lib/useNow";
import { CheckIcon, ClockIcon, CloseIcon, CopyIcon, MergeIcon, PullRequestIcon, WarningIcon, WorkflowIcon } from "./Icons";
import { CheckTimeline } from "./CheckTimeline";
import { CheckTributaries } from "./CheckTributaries";
import { SectionButton, SiteChip } from "./DetailsSite";
import { t } from "../i18n";

/** How the status card looks: good to merge, something wrong, waiting, or done. */
type Tone = "good" | "bad" | "waiting" | "merged" | "closed" | "neutral";

const TONE_ICONS: Record<Tone, ReactNode> = {
  good: <CheckIcon size={16} />,
  bad: <WarningIcon size={16} />,
  waiting: <ClockIcon size={16} />,
  merged: <MergeIcon size={16} />,
  closed: <CloseIcon size={14} />,
  neutral: <PullRequestIcon size={15} />,
};

/** Failed first, then running, passed, and skipped last. */
const CHECK_ORDER: Record<string, number> = { failure: 0, pending: 1, success: 2, cancelled: 3, skipped: 4 };
const checkState = (check: RequestCheck) => check.state ?? "skipped";

/**
 * Where a request stands, in a card: whether it can be merged (and Merge), what its
 * reviewers said, and its checks, as a bar and a list.
 */
export function StatusCard({
  details,
  title,
  tone,
  action,
  note,
  openUrl,
  onShowChecks,
  children,
}: {
  details: RequestDetails;
  /** Its latest commit's checks, each run as a graph. */
  onShowChecks?: () => void;
  title: string;
  tone: Tone;
  action: ReactNode;
  note: string | null;
  openUrl: (url: string) => void;
  children?: ReactNode;
}) {
  const { pipelines } = SITES[details.forge];
  const site = forgeSite(details.forge, details.url);
  // The check in the spotlight: hovering its wave or its row lights up both.
  const [lit, setLit] = useState<string | null>(null);
  const settled = details.state === "merged" || details.state === "closed";
  const said = settled ? null : describeReviews(details.reviews);
  const checks = [...details.checks].sort((a, b) => CHECK_ORDER[checkState(a)] - CHECK_ORDER[checkState(b)]);
  const ran = checks.filter((check) => check.state !== null);
  const words = riverWords(checks, pipelines);
  // Running checks count up to the second; otherwise the clock's ends ("5 minutes ago") still move.
  const now = useNow(anyRunning(checks) ? 1000 : 30_000);
  return (
    <section className={`request-status ${tone}`} aria-label={t("pullRequestView.whereItStands")}>
      <div className="request-status-top">
        <span className="request-status-icon" aria-hidden>
          {TONE_ICONS[tone]}
        </span>
        <div className="request-status-text">
          <div className="request-merge">{title}</div>
          {said && <div className="request-status-said">{said}</div>}
          {note && <div className="request-sign-in">{note}</div>}
        </div>
        {action}
      </div>
      {children}
      {checks.length > 0 && (
        <>
          <div className="request-checks-head">
            <span className="request-checks-title">{pipelines ? t("pullRequestView.pipeline") : t("common.checks")}</span>
            <SiteChip site={site} url={requestChecksUrl(details.forge, details.url)} title={t("common.openTheChecksOnSite", { site })} openUrl={openUrl} />
            {onShowChecks && <SectionButton onClick={onShowChecks} icon={<WorkflowIcon size={12} />} label={t("common.open")} title={t("pullRequestView.openTheChecksEachRunAs")} />}
          </div>
          {/* How they went, said beside the river; with none that ran, there's no river to be beside. */}
          {ran.length > 0 ? (
            <CheckTributaries key={details.number} checks={ran} now={now} openUrl={openUrl} lit={lit} onLight={setLit} words={words} />
          ) : (
            <p className="request-checks-none">{words.title}</p>
          )}
          <CheckTimeline checks={checks} now={now} openUrl={openUrl} lit={lit} onLight={setLit} />
        </>
      )}
    </section>
  );
}

/** A branch the request is from or into: clicking it copies its name (right-click for more). */
export function BranchChip({ name, onMenu }: { name: string; onMenu: (x: number, y: number) => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1200);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      className={`request-ref copies${copied ? " copied" : ""}`}
      onClick={() => void copyText(name).then(() => setCopied(true))}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(event.clientX, event.clientY);
      }}
      title={copied ? t("common.copied") : t("pullRequestView.copyNameRightClickForMore", { name })}
    >
      <span className="chip-text">{name}</span>
      {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
    </button>
  );
}
