import { useEffect, useState, type ReactNode } from "react";
import type { RepoSnapshot } from "../api";
import { plural, relativeTime } from "../lib/format";
import { isMac } from "../lib/platform";
import { useLinkUrl } from "../lib/linkPreview";
import { ActivityIcon, BranchIcon, BroomIcon, CloseIcon, CloudIcon, CommitIcon, ExternalLinkIcon, EyeOffIcon, FolderIcon, PencilIcon, TeamIcon, TerminalIcon } from "./Icons";

interface Props {
  snapshot: RepoSnapshot;
  ahead: number;
  behind: number;
  /** What's running, like "Fetching". */
  running: string | null;
  /** Hidden (or, while soloing, shown) branches. */
  hiddenCount: number;
  soloing: boolean;
  onShowAll: () => void;
  onFetch: (() => void) | null;
  activityOpen: boolean;
  /** The last git command failed. */
  activityFailed: boolean;
  onToggleActivity: () => void;
  /** Who committed this week, on any branch; opens team activity. */
  pulse: { people: number; commits: number } | null;
  teamOpen: boolean;
  onToggleTeam: () => void;
  onReveal: () => void;
  /** Local branches gone from the remote, to offer cleaning up. */
  pruneHint: { count: number; remote: string } | null;
  /** Files you're changing that other branches also changed (some can't be merged: `assets`). */
  elsewhere: { count: number; assets: boolean } | null;
  /** Show the branches and files, in a panel over `anchor`. */
  onElsewhere: (anchor: HTMLElement) => void;
  onPrune: (() => void) | null;
  onDismissPruneHint: () => void;
  /** The account the repository signs in as on its site, when worth showing (after where the branch stands). */
  account?: ReactNode;
}

/** A thin bar at the bottom of the window: where the branch stands, and the repository's folder. */
export function StatusBar(props: Props) {
  const { snapshot, ahead, behind, running, hiddenCount, soloing, onFetch, activityOpen, activityFailed } = props;
  // Re-render every half minute so "Fetched 2 minutes ago" stays right.
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  // While a link is pointed at, the page it opens, in place of the rest, as browsers show it.
  const link = useLinkUrl();
  const commits = snapshot.commits.filter((commit) => commit.kind === "commit").length;
  // Editing a commit's contents is a rebase underneath, said as what it is.
  const editing = Boolean(snapshot.operation?.editing);
  const fetched = snapshot.lastFetched ? `Fetched ${relativeTime(snapshot.lastFetched)}` : "Never fetched";
  return (
    <footer className={`status-bar${link ? " showing-link" : ""}`}>
      {link && (
        <span className="status-link" aria-hidden>
          <ExternalLinkIcon size={12} />
          <span className="button-label">{link}</span>
        </span>
      )}
      {editing ? (
        <span className="status-item strong" title="A commit's contents are being edited">
          <PencilIcon size={12} />
          <span className="button-label">Editing a commit of {snapshot.operation?.branch}</span>
        </span>
      ) : (
        <span className="status-item strong" title={snapshot.headBranch ? `On ${snapshot.headBranch}` : "Detached HEAD"}>
          {snapshot.headBranch ? <BranchIcon size={12} /> : <CommitIcon size={12} />}
          <span className="button-label">{snapshot.headBranch ?? `HEAD at ${snapshot.headCommit?.slice(0, 7) ?? "nothing"}`}</span>
        </span>
      )}
      {snapshot.headBranch &&
        (snapshot.upstream ? (
          <span className="status-item" title={`${ahead} to push, ${behind} to pull`}>
            <CloudIcon size={12} />
            <span className="button-label">{snapshot.upstream.name}</span>
            {ahead > 0 && <span className="status-count button-label">↑{ahead}</span>}
            {behind > 0 && <span className="status-count button-label">↓{behind}</span>}
            {ahead === 0 && behind === 0 && <span className="muted button-label">up to date</span>}
          </span>
        ) : (
          snapshot.remotes.length > 0 && <span className="status-item muted"><span className="button-label">Not pushed yet</span></span>
        ))}
      {props.account}
      {snapshot.remotes.length > 0 &&
        (onFetch ? (
          <button className="status-item status-button" onClick={onFetch} title="Fetch now">
            <span className="button-label">{fetched}</span>
          </button>
        ) : (
          <span className="status-item muted"><span className="button-label">{fetched}</span></span>
        ))}
      {props.pruneHint && props.onPrune && (
        <span className="status-item status-hint">
          <button
            className="status-button"
            onClick={props.onPrune}
            title="Their remote branches were deleted, usually because their pull requests were merged"
          >
            <BroomIcon size={12} />
            <span className="button-label">{props.pruneHint.count} {props.pruneHint.count === 1 ? "branch" : "branches"} gone from {props.pruneHint.remote}</span>
            <span className="status-hint-action button-label">Clean up</span>
          </button>
          <button className="status-hint-close" onClick={props.onDismissPruneHint} aria-label="Hide this" title="Hide this until another branch goes">
            <CloseIcon size={10} />
          </button>
        </span>
      )}
      {props.elsewhere && !editing && (
        <button
          className={`status-item status-button elsewhere${props.elsewhere.assets ? " assets" : ""}`}
          data-tour="elsewhere"
          onClick={(event) => props.onElsewhere(event.currentTarget)}
          title="Files you're changing that someone also changed recently on another branch: click to see the branches"
          aria-haspopup="dialog"
        >
          <BranchIcon size={12} />
          <span className="button-label">{props.elsewhere.count} {props.elsewhere.count === 1 ? "file" : "files"} also changed elsewhere</span>
        </button>
      )}
      {running && <span className="status-item running"><span className="button-label">{running}…</span></span>}
      {snapshot.operation && !editing && (
        <span className="status-item warning">
          <span className="button-label">
            {{ merge: "Merge", rebase: "Rebase", cherryPick: "Cherry-pick", revert: "Revert", applyPatches: "Applying patches", other: "Git operation" }[snapshot.operation.kind]}
            {snapshot.operation.kind === "applyPatches" ? "" : " in progress"}
          </span>
        </span>
      )}
      <span className="status-fill" />
      {hiddenCount > 0 && (
        <button className="status-item status-button" onClick={props.onShowAll} title="Show every branch">
          <EyeOffIcon size={12} />
          <span className="button-label">{soloing ? `Showing ${hiddenCount} soloed` : `${hiddenCount} hidden`}</span>
        </button>
      )}
      {props.pulse && props.pulse.people > 0 && (
        <button
          className={`status-item status-button${props.teamOpen ? " active" : ""}`}
          data-tour="pulse"
          onClick={props.onToggleTeam}
          title={`${plural(props.pulse.commits, "commit")} on any branch in the last 7 days: show team activity`}
        >
          <TeamIcon size={12} />
          <span className="button-label">{props.pulse.people === 1 ? "1 person" : `${props.pulse.people} people`} this week</span>
        </button>
      )}
      <span className="status-item muted">
        <span className="button-label">
          {commits.toLocaleString()}
          {snapshot.truncated ? "+" : ""} {commits === 1 ? "commit" : "commits"}
        </span>
      </span>
      <button
        className={`status-item status-button${activityOpen ? " active" : ""}`}
        data-tour="activity"
        onClick={props.onToggleActivity}
        title="Show the git commands Tributary ran"
      >
        <ActivityIcon size={12} />
        <span className="button-label">Activity</span>
        {activityFailed && <span className="status-dot" aria-label="The last command failed" />}
      </button>
      {snapshot.wsl && (
        <span
          className={`wsl-chip${snapshot.wsl.git ? "" : " fallback"}`}
          title={
            snapshot.wsl.git
              ? `Uses git ${snapshot.wsl.git} from ${snapshot.wsl.distro} (WSL)`
              : `git isn't installed in ${snapshot.wsl.distro} (WSL), so Git for Windows is used`
          }
        >
          <TerminalIcon size={12} />
          <span className="chip-text">{snapshot.wsl.distro}</span>
        </span>
      )}
      <button className="status-item status-button path" onClick={props.onReveal} title={isMac ? "Show in Finder" : "Show in Explorer"}>
        <FolderIcon size={12} />
        {/* Inside WSL, the folder as it's known there. */}
        <span className="status-path">{snapshot.wsl?.path ?? snapshot.path}</span>
      </button>
    </footer>
  );
}
