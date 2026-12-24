import { useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { RefLabel } from "../../api";
import { BranchSyncContext } from "../../lib/branchSync";
import { PullRequestsContext } from "../../lib/pullRequests";
import { refPills } from "../../lib/refs";

/** The most labels a commit's second line shows, however much room there is: the rest are behind "+N". */
export const MOST_LABELS = 4;

/** What gets cut short when a line is too full: the labels' names, the author and the date. */
const CUT_SHORT = ".ref-name, .second-line-text > span";

interface Props {
  refs: RefLabel[];
  /** The commit's labels, at most this many of them and "+N" for the rest. */
  labels: (limit: number) => ReactNode;
  author?: ReactNode;
  date?: ReactNode;
}

/**
 * The line under a commit's message, when that's where the labels go: the labels first, near
 * the graph, then the author and the date (those that are shown). A line that's too full gives
 * up its last labels first, behind "+N"; then the author's name is cut short, then the label.
 */
export function SecondLine({ refs, labels, author, date }: Props) {
  const line = useRef<HTMLSpanElement>(null);
  const count = useMemo(() => refPills(refs).length, [refs]);
  const limit = useLabelsThatFit(line, refs, count);
  return (
    <span ref={line} className="second-line">
      {/* Drawn anew with fewer labels: a name that was cut short may have room again. */}
      {count > 0 && <LabelsUpTo key={limit} limit={limit} labels={labels} />}
      {(author || date) && (
        <span className="second-line-text">
          {author}
          {author && date && (
            <i className="second-line-dot" aria-hidden>
              ·
            </i>
          )}
          {date}
        </span>
      )}
    </span>
  );
}

function LabelsUpTo({ limit, labels }: { limit: number; labels: (limit: number) => ReactNode }) {
  return labels(limit);
}

/**
 * How many of a commit's labels (`count` of them, for `refs`) fit on `line` with nothing cut short, at least one.
 * Worked out before the line is painted, and again when its room or what's on the labels changes.
 */
function useLabelsThatFit(line: RefObject<HTMLElement | null>, refs: RefLabel[], count: number): number {
  const most = Math.min(count, MOST_LABELS);
  const several = most > 1;
  // How many to try, and which try from the start this is.
  const [fit, setFit] = useState({ limit: most, round: 0 });
  // Its pull request's badge, how far it is from its upstream: both make a label wider.
  const pullRequests = useContext(PullRequestsContext);
  const sync = useContext(BranchSyncContext);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) first.current = false;
    else setFit(({ round }) => ({ limit: most, round: round + 1 }));
  }, [refs, most, pullRequests, sync]);
  useLayoutEffect(() => {
    if (!several || fit.limit <= 1 || !line.current) return;
    const cut = [...line.current.querySelectorAll<HTMLElement>(CUT_SHORT)].some((part) => part.scrollWidth > part.clientWidth + 1);
    if (cut) setFit(({ limit, round }) => ({ limit: limit - 1, round }));
  }, [line, several, fit]);
  // From the width it was just worked out for, so no change in between is missed.
  useLayoutEffect(() => {
    const element = line.current;
    if (!several || !element) return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      setFit(({ round }) => ({ limit: most, round: round + 1 }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [line, several, most]);
  return Math.min(fit.limit, most);
}
