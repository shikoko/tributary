import { useContext, useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { fullRefName, type Stacked, type Visibility } from "../../api";
import { describeRebased, describeSync, type BranchSync } from "../../lib/branchSync";
import { pressLabel } from "../../lib/drag";
import { entryLane, type LaneLabel } from "../../lib/lanes";
import { describeProtected, ProtectedBranchesContext } from "../../lib/protectedBranches";
import { PullRequestsContext } from "../../lib/pullRequests";
import type { RefEntry } from "../../lib/refs";
import { CheckIcon, EyeIcon, EyeOffIcon, LaptopIcon, RebaseIcon, ShieldCheckIcon, ShieldIcon } from "../Icons";
import { PullRequestBadge } from "../RefPills";
import { t } from "../../i18n";

/**
 * How far in a row starts, at this depth in folders. Every row starts with a chevron's
 * width (a folder's chevron, or nothing), so a folder's icon and name line up with its
 * neighbours', and its branches' are one step in.
 */
export const rowIndent = (depth: number) => 6 + depth * 16;

/** What clicking, double-clicking and right-clicking an entry does. */
export interface RefHandlers {
  onSelect: (commitId: string) => void;
  /** Double-click: check the branch out. */
  onActivate: (entry: RefEntry) => void;
  onContextMenu: (entry: RefEntry, x: number, y: number) => void;
  /** Alt+click: highlight the entry's history. */
  onFocus: (entry: RefEntry) => void;
  /** The eye button: hide or show the entry in the graph. */
  onToggleVisible: (entry: RefEntry) => void;
  /** The pointer is on a branch or tag, or has left it (null): its lanes light up. */
  onLaneHover: (label: LaneLabel | null) => void;
}

interface Props {
  entry: RefEntry;
  label: string;
  icon: ReactNode;
  /** How deep in folders it is. */
  depth?: number;
  selected: boolean;
  visibility: Visibility;
  /** Commits to push and to pull, for a branch with an upstream. */
  counts?: BranchSync;
  /** For a branch built on another unmerged branch: which, and whether that was rewritten since. */
  stack?: Stacked;
  handlers: RefHandlers;
  /** A local branch that isn't on any remote. */
  localOnly?: boolean;
}

/**
 * Lights the entry's lanes (`lane`: none for a stash or a hidden branch) while the pointer is on
 * its row. They go out when it leaves, and also when the branch is hidden or its row is taken
 * away (with the whole sidebar, or by the filter): there may be no word of the pointer leaving
 * then, and the lane would be lit when the branch is shown again, with the rest of the graph
 * faded. WebKit has none when what's right under the pointer went, as the eye's icon does.
 */
function useLaneLight(lane: LaneLabel | null, onLaneHover: RefHandlers["onLaneHover"]) {
  const lit = useRef(false);
  const latest = useRef(onLaneHover);
  latest.current = onLaneHover;
  const hasLane = lane !== null;
  useEffect(
    () => () => {
      if (lit.current) latest.current(null);
      lit.current = false;
    },
    [hasLane],
  );
  return {
    onPointerEnter: () => {
      if (!lane) return;
      lit.current = true;
      onLaneHover(lane);
    },
    onPointerLeave: () => {
      if (!lit.current) return;
      lit.current = false;
      onLaneHover(null);
    },
  };
}

/** A branch, remote branch, tag or stash in the sidebar. Branches can be dragged onto commits to merge or rebase. */
export function RefItem({ entry, label, icon, depth = 0, selected, visibility, counts, stack, handlers, localOnly = false }: Props) {
  const pullRequests = useContext(PullRequestsContext);
  const light = useLaneLight(entryLane(entry), handlers.onLaneHover);
  // A shield in place of its icon, with the checked-out branch's tick in it.
  const protectedBranch = useContext(ProtectedBranchesContext)(entry);
  // The branch below, without the folder both are in ("on export" for feature/export).
  const folder = label && entry.name.endsWith(label) ? entry.name.slice(0, entry.name.length - label.length) : "";
  const below = stack && folder && stack.on.startsWith(folder) ? stack.on.slice(folder.length) : stack?.on;
  const fullName = fullRefName(entry);
  const soloing = visibility.solo.length > 0;
  const soloed = soloing && fullName !== null && visibility.solo.includes(fullName);
  const canHide = fullName !== null && !entry.current;
  const pr =
    entry.kind === "branch"
      ? pullRequests?.find(entry.name, true, [], entry.upstream)
      : entry.kind === "remote"
        ? pullRequests?.find(entry.name, false, [])
        : undefined;
  return (
    <li>
      <div
        className={`sidebar-item${selected && !entry.hidden ? " selected" : ""}${entry.current ? " current" : ""}${entry.hidden ? " hidden-ref" : ""}`}
        style={{ paddingLeft: rowIndent(depth) }}
        // A commit dropped on a branch is cherry-picked onto it.
        data-drop-branch={entry.kind === "branch" ? entry.name : undefined}
        // A link to its commit: Enter goes there. (A button's insides can't be reached on their
        // own, and this has buttons in it: the eye, and a pull request's badge.)
        role="link"
        tabIndex={0}
        // Its lane lights up in the graph.
        {...light}
        onPointerDown={(event) => {
          if (entry.kind !== "stash" && !entry.hidden && !event.altKey) pressLabel(event, entry.name, entry.kind === "branch");
        }}
        onClick={(event) => (event.altKey && entry.kind !== "stash" ? handlers.onFocus(entry) : handlers.onSelect(entry.commitId))}
        onKeyDown={(event) => event.key === "Enter" && handlers.onSelect(entry.commitId)}
        onDoubleClick={() => !entry.hidden && handlers.onActivate(entry)}
        // Only its menu: going to its commit too would scroll the graph away from where you are.
        onContextMenu={(event: MouseEvent) => {
          event.preventDefault();
          handlers.onContextMenu(entry, event.clientX, event.clientY);
        }}
        title={entry.kind === "stash" ? `${entry.name}: ${entry.summary}` : entry.hidden ? t("refItem.entrynameHidden", { entryName: entry.name }) : entry.name}
      >
        <span className="sidebar-chevron" />
        {protectedBranch ? (
          <span className="sidebar-icon" title={describeProtected(protectedBranch)}>
            {entry.current ? <ShieldCheckIcon size={13} /> : <ShieldIcon size={13} />}
          </span>
        ) : (
          <span className="sidebar-icon">{entry.current ? <CheckIcon size={13} /> : icon}</span>
        )}
        <span className="sidebar-name">{label}</span>
        {stack && (
          <span
            className={`sidebar-stack${stack.moved ? " moved" : ""}`}
            title={
              stack.moved
                ? t("refItem.builtOnAnEarlierVersionOf", { on: stack.on, entryName: entry.name })
                : t("refItem.builtOnOnRebasingEntrynameMoves", { on: stack.on, entryName: entry.name, on2: stack.on })
            }
          >
            {stack.moved ? t("refItem.belowMoved", { below }) : t("refItem.onBelow", { below })}
          </span>
        )}
        {localOnly && (
          <span className="sidebar-local" title={t("refItem.entrynameIsOnlyOnThisComputer", { entryName: entry.name })}>
            <LaptopIcon size={12} />
          </span>
        )}
        {pr && <PullRequestBadge pr={pr} onOpen={pullRequests!.open} />}
        {counts?.rebased ? (
          // Its upstream was rebased elsewhere with its commits: said in place of how far apart they are.
          <span className="sidebar-counts rebased" title={describeRebased({ ...counts, upstream: entry.upstream ?? counts.upstream }) ?? undefined}>
            <RebaseIcon size={11} />
            <span>{t("refItem.rebased")}</span>
          </span>
        ) : (
          counts &&
          (counts.ahead > 0 || counts.behind > 0) && (
            <span className="sidebar-counts" title={describeSync({ ...counts, upstream: entry.upstream ?? counts.upstream }) ?? undefined}>
              {counts.ahead > 0 && <span>↑{counts.ahead}</span>}
              {counts.behind > 0 && <span>↓{counts.behind}</span>}
            </span>
          )
        )}
        {canHide && (
          <button
            className={`sidebar-eye${entry.hidden ? " off" : ""}${soloed ? " solo" : ""}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              handlers.onToggleVisible(entry);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            title={
              soloing
                ? soloed
                  ? t("refItem.stopShowingOnlyEntryname", { entryName: entry.name })
                  : t("refItem.alsoShowEntryname", { entryName: entry.name })
                : entry.hidden
                  ? t("refItem.showEntrynameInTheGraph", { entryName: entry.name })
                  : t("refItem.hideEntrynameFromTheGraph", { entryName: entry.name })
            }
            aria-label={entry.hidden ? t("refItem.showEntryname", { entryName: entry.name }) : t("refItem.hideEntryname", { entryName: entry.name })}
          >
            {entry.hidden ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
          </button>
        )}
      </div>
    </li>
  );
}
