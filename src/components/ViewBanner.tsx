import type { Focus } from "../app/constants";
import { baseName } from "../lib/paths";
import { plural } from "../lib/format";
import { ChevronDownIcon, ChevronUpIcon, EyeIcon, FileHistoryIcon } from "./Icons";
import { Button } from "./ui/Button";
import { Switch } from "./ui/Switch";

interface Props {
  focus: Focus | null;
  /** Only the checked-out branch's own (first-parent) history is shown. */
  firstParent: boolean;
  /** The branches shown on their own, as full ref names. */
  solo: string[];
  /** The checked-out branch, or "HEAD". */
  branchLabel: string;
  /** Highlighting the user's own commits. */
  mine: boolean;
  /** How many loaded commits are highlighted. */
  focusedCount: number;
  /** For a file's history: the rows of the loaded commits that changed it. */
  pathMatches: number[];
  /** For a file's history: the switch to list only its commits, and whether they're what's listed. */
  onlyCommits: boolean;
  showingOnly: boolean;
  /** More of them can be loaded, while they're listed on their own. */
  moreToLoad: boolean;
  onOnlyCommits: (on: boolean) => void;
  selectedIndex: number | undefined;
  onStep: (direction: -1 | 1) => void;
  /** Leave the highlight, or show every branch again. */
  onShowEverything: () => void;
}

/** Says what part of the history is highlighted or shown, with a way back to all of it. */
export function ViewBanner(props: Props) {
  const { focus, firstParent, solo, branchLabel, mine, focusedCount, pathMatches, selectedIndex, onStep, onShowEverything } = props;
  return (
    <div className="view-banner" role="status">
      {focus?.kind === "path" ? <FileHistoryIcon size={14} /> : <EyeIcon size={14} />}
      {focus?.kind === "path" ? (
        props.showingOnly ? (
          <span>
            Showing the {plural(pathMatches.length, "commit")}
            {props.moreToLoad ? "+" : ""} that changed{" "}
            <strong title={focus.path}>
              {baseName(focus.path)}
              {focus.folder ? "/" : ""}
            </strong>
            .
          </span>
        ) : (
          <span>
            Highlighting the {plural(focus.ids.length, "commit")}
            {focus.truncated ? "+" : ""} that changed{" "}
            <strong title={focus.path}>
              {baseName(focus.path)}
              {focus.folder ? "/" : ""}
            </strong>
            {focus.ids.length > pathMatches.length && ` (${(focus.ids.length - pathMatches.length).toLocaleString()} not loaded)`}.
          </span>
        )
      ) : focus?.kind === "history" ? (
        <span>
          Highlighting <strong>{focus.name}</strong>'s history.
        </span>
      ) : focus?.kind === "author" ? (
        <span>
          Highlighting <strong>{mine ? "your" : `${focus.name || focus.email}'s`}</strong> commits ({focusedCount} loaded).
        </span>
      ) : firstParent ? (
        <span>
          Showing only <strong>{branchLabel}</strong>'s own history.
        </span>
      ) : (
        <span>
          Showing only{" "}
          <strong>
            {solo
              .map((name) => name.replace(/^refs\/(heads|remotes|tags)\//, ""))
              .slice(0, 4)
              .join(", ")}
            {solo.length > 4 ? ` and ${solo.length - 4} more` : ""}
          </strong>{" "}
          (and {branchLabel}).
        </span>
      )}
      {focus?.kind === "path" && pathMatches.length > 0 && (
        <span className="banner-steps">
          <Button kind="icon" onClick={() => onStep(-1)} title="Newer change" aria-label="Newer change">
            <ChevronUpIcon size={13} />
          </Button>
          <span className="banner-step-count">
            {selectedIndex !== undefined && pathMatches.includes(selectedIndex)
              ? `${pathMatches.indexOf(selectedIndex) + 1} of ${pathMatches.length}`
              : plural(pathMatches.length, "change")}
          </span>
          <Button kind="icon" onClick={() => onStep(1)} title="Older change" aria-label="Older change">
            <ChevronDownIcon size={13} />
          </Button>
        </span>
      )}
      {focus?.kind === "path" && (
        <label className="banner-switch">
          <Switch label="Only these commits" on={props.onlyCommits} onChange={props.onOnlyCommits} />
          <span>Only these commits</span>
        </label>
      )}
      <Button kind="link" onClick={onShowEverything}>
        {focus?.kind === "path" ? "Close (Esc)" : focus ? "Show everything (Esc)" : "Show all branches"}
      </Button>
    </div>
  );
}
