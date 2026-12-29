import { useContext, useId, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { FileChange, Lock, Overlap } from "../api";
import { describeActor, useActorName } from "../lib/actorNames";
import { overlapTitle } from "../lib/elsewhere";
import { lockOwner } from "../lib/locks";
import { FileSizesShown } from "../lib/fileSizes";
import { compactTime, formatBytes, fullDate, relativeTime } from "../lib/format";
import { FileKindIcon } from "./FileKindIcon";
import { ShownSize } from "./FileSizes";
import { BranchIcon, CheckIcon, ChevronRightIcon, CommentIcon, FolderIcon, LockIcon } from "./Icons";
import type { FolderRow } from "../lib/fileTree";
import type { SelectHow } from "../lib/selection";
import { locale, t } from "../i18n";

/** Each status's letter, and its colour role in the stylesheet (--added, --added-rgb, …). */
export const FILE_STATUS: Record<FileChange["status"], { letter: string; role: string; label: string }> = {
  added: { letter: "A", role: "added", label: t("fileLine.added") },
  modified: { letter: "M", role: "warning", label: t("fileLine.modified") },
  deleted: { letter: "D", role: "removed", label: t("common.deleted") },
  renamed: { letter: "R", role: "info", label: t("fileLine.renamed") },
  copied: { letter: "C", role: "purple", label: t("common.copied") },
  untracked: { letter: "?", role: "teal", label: t("fileLine.untracked") },
  conflicted: { letter: "!", role: "danger", label: t("fileLine.conflicted") },
};

/** A conflicted file that's fixed: a tick, not a letter. */
const FIXED = { letter: "", role: "added", label: t("fileLine.fixed") };

interface FileLineProps {
  file: FileChange;
  /** A button shown on hover, like "Stage". */
  action?: { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean };
  /** Buttons that are always shown, like "Mine" and "Theirs" for a conflicted file. */
  choices?: { label: string; title: string; onClick: () => void; disabled?: boolean }[];
  /** Its Git LFS lock. */
  lock?: Lock;
  /** Stands out, like the file whose history is highlighted. */
  highlighted?: boolean;
  /** Another branch also changed it since yours split off. */
  elsewhere?: Overlap;
  onContextMenu?: (file: FileChange, x: number, y: number) => void;
  /** Show its changes (on click, Enter or Space). */
  onOpen?: (file: FileChange) => void;
  /** Its changes are the ones shown. */
  shown?: boolean;
  /** In a tree, this many folders in: its name alone, indented (its folder is above it). */
  depth?: number;
  /** With its size, how long ago it last changed: the list goes by that. */
  when?: boolean;
  /** How many comments a pull request has on its lines. */
  comments?: number;
  /** A few words about it in its folder's place, like "3 conflicts" for a conflicted file. */
  note?: string;
  /** With a note, its folder too: another file listed has the same name. */
  withFolder?: boolean;
  /** A conflicted file that's fixed: ticked. */
  fixed?: boolean;
  /** Selected, with others or alone, to do something to all of them. */
  chosen?: boolean;
  /** It was clicked, with Shift or Ctrl (⌘) or not: files can be selected in this list. */
  onPick?: (how: SelectHow) => void;
}

/** "Locked by you" or "Locked by rosa 2 days ago". */
export function lockTitle(lock: Lock): string {
  const when = lock.lockedAt ? Date.parse(lock.lockedAt) : NaN;
  return t("fileLine.lockedByLockownerValue", { lockOwner: lockOwner(lock), value: Number.isNaN(when) ? "" : ` ${relativeTime(when / 1000)}` });
}

const howOf = (event: MouseEvent | KeyboardEvent): SelectHow => ({ extend: event.shiftKey, toggle: event.metaKey || event.ctrlKey });
/** Shift or Ctrl (⌘) is held: this selects, rather than opens. */
const selects = (event: MouseEvent | KeyboardEvent) => event.shiftKey || event.metaKey || event.ctrlKey;

/** Selects the row `event` is on, and keeps it in sight: the selected files' bar can come up over it. */
function pickRow(event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, onPick: (how: SelectHow) => void) {
  const row = event.currentTarget;
  event.preventDefault();
  row.focus({ preventScroll: true });
  onPick(howOf(event));
  requestAnimationFrame(() => row.scrollIntoView?.({ block: "nearest" }));
}

/** Shift-clicking would select the text from the last click to here. */
const keepText = (event: MouseEvent) => selects(event) && event.preventDefault();

export function FileLine({ file, action, choices, lock, highlighted, onContextMenu, elsewhere, onOpen, shown, depth, when, comments, note, withFolder, fixed, chosen, onPick }: FileLineProps) {
  const inTree = depth !== undefined;
  const status = fixed ? FIXED : FILE_STATUS[file.status];
  // Untracked folders are listed as "dir/" when everything inside them is new.
  const isFolder = file.path.endsWith("/");
  const path = isFolder ? file.path.slice(0, -1) : file.path;
  const slash = path.lastIndexOf("/");
  // An Unreal actor saved in its own file is named by a hash: show its name in the editor,
  // and its class and level, instead.
  const actor = useActorName(file.path);
  const actorName = actor && (actor.label ?? actor.class);
  const name = actorName ?? path.slice(slash + 1) + (isFolder ? "/" : "");
  const dir = actor && actorName ? [actor.label && actor.class, actor.level].filter(Boolean).join(" · ") : slash >= 0 && !inTree ? path.slice(0, slash) : "";
  const title = `${file.oldPath ? `${status.label}: ${file.oldPath} → ${file.path}` : `${status.label}: ${file.path}`}${actor && actorName ? `\n${describeActor(actor)}` : ""}`;
  const open = onOpen && !isFolder ? () => onOpen(file) : undefined;
  // With sizes, a second line: how big it is, then what's beside the name otherwise. The line's
  // there while they're read, so the name doesn't move when they come.
  const sizes = useContext(FileSizesShown);
  const size = sizes?.of.get(file.path);
  const marks = (
    <>
      <span className={`file-name${actorName ? " actor" : ""}`}>{name}</span>
      {lock && (
        <span className={`file-lock ${lock.mine ? "mine" : "theirs"}`}>
          <LockIcon size={11} />
          {!lock.mine && <span className="file-lock-owner">{lock.owner}</span>}
        </span>
      )}
      {elsewhere && (
        <span className={`file-elsewhere${elsewhere.unmergeable ? " assets" : ""}`} title={overlapTitle(elsewhere)}>
          <BranchIcon size={11} />
        </span>
      )}
    </>
  );
  const folder = dir && (!note || withFolder) && (
    <span className={`file-dir${actorName ? " actor" : ""}`}>
      <bdi>{dir}</bdi>
    </span>
  );
  return (
    <li
      className={`file${highlighted ? " highlighted" : ""}${choices ? " with-choices" : ""}${open ? " openable" : ""}${shown ? " shown" : ""}${inTree ? " in-tree" : ""}${fixed ? " fixed" : ""}${chosen ? " chosen" : ""}${sizes ? " sized" : ""}`}
      style={inTree ? ({ "--depth": depth } as CSSProperties) : undefined}
      title={lock ? `${title}\n${lockTitle(lock)}` : title}
      tabIndex={open || onPick ? 0 : undefined}
      aria-current={shown || undefined}
      aria-description={chosen ? t("severalFiles.selected") : undefined}
      onMouseDown={onPick && keepText}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        if (onPick && selects(event)) return pickRow(event, onPick);
        // Selecting starts again from here.
        onPick?.({});
        open?.();
      }}
      onKeyDown={
        (open || onPick) &&
        ((event) => {
          if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          if (onPick && selects(event)) return pickRow(event, onPick);
          event.preventDefault();
          open?.();
        })
      }
      onContextMenu={
        onContextMenu &&
        ((event) => {
          event.preventDefault();
          onContextMenu(file, event.clientX, event.clientY);
        })
      }
    >
      <span className="file-status" style={{ color: `var(--${status.role})`, background: `rgb(var(--${status.role}-rgb) / 0.14)` }}>
        {fixed ? <CheckIcon size={11} /> : <span className="chip-text">{status.letter}</span>}
      </span>
      <FileKindIcon path={file.path} />
      {sizes ? (
        <span className="file-lines">
          <span className="file-line">{marks}</span>
          {(size || sizes.reading || folder) && (
            <span className="file-line under">
              {size && <ShownSize name={name} size={size} large={sizes.large} />}
              {when && size?.changedAt !== undefined && (
                <span className="file-when" title={fullDate(size.changedAt)}>
                  {compactTime(size.changedAt)}
                </span>
              )}
              {folder}
            </span>
          )}
        </span>
      ) : (
        marks
      )}
      {note && (
        <span className="file-note" title={note}>
          {note}
        </span>
      )}
      {!sizes && folder}
      {comments ? (
        <span className="file-comments" title={t("fileLine.countCommentsOnItsLines", { count: comments })}>
          <CommentIcon size={12} />
          {comments}
        </span>
      ) : null}
      {choices && (
        <span className="file-choices">
          {choices.map((choice) => (
            <button
              key={choice.label}
              className="file-choice"
              onClick={choice.onClick}
              disabled={choice.disabled}
              title={choice.title}
            >
              <span className="button-label">{choice.label}</span>
            </button>
          ))}
        </span>
      )}
      {action && (
        <button
          className="file-action"
          onClick={action.onClick}
          disabled={action.disabled}
          title={action.label}
          aria-label={`${action.label} ${file.path}`}
        >
          {action.icon}
        </button>
      )}
    </li>
  );
}

interface FolderLineProps {
  row: FolderRow;
  onToggle: () => void;
  action?: { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean };
  /** Everything in it is selected. */
  chosen?: boolean;
  onPick?: (how: SelectHow) => void;
  onContextMenu?: (x: number, y: number) => void;
}

/**
 * A folder in the changed files' tree: open or closed (a click), with how many of the files
 * in it were added, changed and deleted, how big they are together, and (when given) a button for everything in it, like
 * "Stage folder", shown on hover as a file's is. With Shift or Ctrl (⌘), a click selects what's in it.
 */
export function FolderLine({ row, onToggle, action, chosen, onPick, onContextMenu }: FolderLineProps) {
  const { added, changed, deleted } = row.counts;
  // A folder's only file says how big it is itself.
  const total = added + changed + deleted > 1 && row.bytes > 0 ? formatBytes(row.bytes) : null;
  // Shown as "+2 −1 27 MB", read out as words ("2 added, 1 deleted, 27 MB") after the folder's name.
  const said = [added > 0 && t("fileLine.addedAdded", { added: added.toLocaleString(locale()) }), changed > 0 && t("fileLine.changedChanged", { changed: changed.toLocaleString(locale()) }), deleted > 0 && t("fileLine.deletedDeleted", { deleted: deleted.toLocaleString(locale()) }), total];
  const countsId = useId();
  return (
    <li
      className={`file in-tree file-folder${chosen ? " chosen" : ""}`}
      style={{ "--depth": row.depth } as CSSProperties}
      onMouseDown={onPick && keepText}
      onContextMenu={
        onContextMenu &&
        ((event) => {
          event.preventDefault();
          onContextMenu(event.clientX, event.clientY);
        })
      }
    >
      <span id={countsId} hidden>
        {said.filter(Boolean).join(", ")}
      </span>
      <button className="file-folder-toggle" aria-expanded={row.open} aria-describedby={countsId} aria-description={chosen ? t("severalFiles.selected") : undefined} onClick={(event) => (onPick && selects(event) ? pickRow(event, onPick) : onToggle())} title={row.path}>
        <ChevronRightIcon size={12} className={`file-folder-chevron${row.open ? " open" : ""}`} />
        <FolderIcon size={14} className="file-folder-icon" />
        <span className="file-folder-name">
          <bdi>{row.name}</bdi>
        </span>
        <span className="file-folder-counts" aria-hidden="true">
          {added > 0 && <span className="added">+{added.toLocaleString(locale())}</span>}
          {changed > 0 && <span className="changed">~{changed.toLocaleString(locale())}</span>}
          {deleted > 0 && <span className="deleted">−{deleted.toLocaleString(locale())}</span>}
          {total && <span className="total">{total}</span>}
        </span>
      </button>
      {action && (
        <button className="file-action" onClick={action.onClick} disabled={action.disabled} title={action.label} aria-label={`${action.label} ${row.path}`}>
          {action.icon}
        </button>
      )}
    </li>
  );
}
