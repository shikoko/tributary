import { useContext, useMemo, useState, type ReactNode } from "react";
import type { DiffSource, FileChange, Lock, Overlap } from "../../api";
import { folderKey, inFolder, placesOf } from "../../lib/fileSelection";
import { FileSizesShown } from "../../lib/fileSizes";
import { sortFiles, type FileSort } from "../../lib/fileSort";
import { fileTreeRows, isFolderRow } from "../../lib/fileTree";
import { keyLetter } from "../../lib/keyLetter";
import type { SelectHow } from "../../lib/selection";
import { useFilesLayout } from "../FilesLayoutSwitch";
import { FileLine, FolderLine } from "../FileLine";
import { FileList } from "../FileList";
import { FilesTotal } from "../FileSizes";
import { Button } from "../ui/Button";
import type { FilePicking } from "./useFileChoice";
import { t } from "../../i18n";

interface Props {
  title: string;
  files: FileChange[];
  sort: FileSort;
  empty: string;
  bulk: { label: string; onClick: () => void };
  fileAction: (file: FileChange) => { label: string; icon: ReactNode; onClick: () => void };
  /** The same for a folder in the tree: everything changed in it, like "Stage folder". */
  folderAction: (files: FileChange[]) => { label: string; icon: ReactNode; onClick: () => void };
  busy: boolean;
  lockOf: (path: string) => Lock | undefined;
  onFileMenu: (file: FileChange, x: number, y: number, source: DiffSource) => void;
  /** Where else a file was changed, if anywhere. */
  elsewhereOf?: (path: string) => Overlap | undefined;
  /** Staged or unstaged: what a file's changes are compared against. */
  source: DiffSource;
  onOpen: (file: FileChange, source: DiffSource) => void;
  /** The file whose changes are shown. */
  isShown: (path: string, source: DiffSource) => boolean;
  /** Its selected files, and selecting others. */
  picking: FilePicking;
}

/**
 * Staged or unstaged files, each with a button to move it to the other list, and one for all of
 * them. As a tree of their folders (the List or Tree choice), each folder has a button for
 * everything changed in it.
 */
export function FileSection({ title, files: listed, sort, empty, bulk, fileAction, folderAction, busy, lockOf, onFileMenu, elsewhereOf, source, onOpen, isShown, picking }: Props) {
  const [layout] = useFilesLayout();
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (path: string) =>
    setClosed((before) => {
      const next = new Set(before);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const sizes = useContext(FileSizesShown);
  const files = useMemo(() => sortFiles(listed, sort, sizes?.of), [listed, sort, sizes?.of]);
  const rows = useMemo(() => (layout === "tree" ? fileTreeRows(files, closed, sizes?.of, sort) : null), [layout, files, closed, sizes?.of, sort]);
  const inside = (folder: string) => inFolder(files, folder);
  const { chosen } = picking;
  const pick = (key: string) => (how: SelectHow) => picking.onPick(placesOf(files, rows), key, how);
  // Clicked in, rather than reached with Tab: Shift or Ctrl pressed then, to select, doesn't
  // draw the focus ring around the file clicked before.
  const [clickedIn, setClickedIn] = useState(false);
  const fileLine = (file: FileChange, depth?: number) => (
    <FileLine
      file={file}
      depth={depth}
      when={sort.by === "time"}
      action={{ ...fileAction(file), disabled: busy }}
      lock={lockOf(file.path)}
      elsewhere={elsewhereOf?.(file.path)}
      onContextMenu={(file, x, y) => onFileMenu(file, x, y, source)}
      onOpen={(file) => onOpen(file, source)}
      shown={isShown(file.path, source)}
      chosen={chosen.has(file.path)}
      onPick={pick(file.path)}
    />
  );
  return (
    <section
      className={`files${clickedIn ? " clicked-in" : ""}`}
      onPointerDown={() => setClickedIn(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setClickedIn(false)}
      onKeyDown={(event) => {
        if (event.key === "Tab") setClickedIn(false);
        // Ctrl+A (⌘A) here: every file in this list, rather than all of the window's text.
        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && keyLetter(event) === "a" && files.length > 0) {
          event.preventDefault();
          picking.onPickAll(placesOf(files, rows));
        }
      }}
    >
      <h3>
        {title}
        <span className="hint">
          {t("count.file", { count: files.length })}
          <FilesTotal files={files} sizes={sizes} />
        </span>
        <span className="spacer" />
        {files.length > 0 && (
          <Button kind="link" onClick={bulk.onClick} disabled={busy}>
            {bulk.label}
          </Button>
        )}
      </h3>
      {files.length === 0 ? (
        <div className="muted">{empty}</div>
      ) : rows ? (
        <FileList
          items={rows}
          isFolder={isFolderRow}
          keyOf={(row) => (row.kind === "folder" ? `folder:${row.path}` : `${row.file.status}:${row.file.oldPath ?? ""}:${row.file.path}`)}
          render={(row) =>
            row.kind === "folder" ? (
              <FolderLine
                row={row}
                onToggle={() => toggle(row.path)}
                action={{ ...folderAction(inside(row.path)), disabled: busy }}
                onPick={pick(folderKey(row.path))}
                {...(chosen.size > 0 && inside(row.path).every((file) => chosen.has(file.path)) && { chosen: true, onContextMenu: (x, y) => onFileMenu(inside(row.path)[0], x, y, source) })}
              />
            ) : (
              fileLine(row.file, row.depth)
            )
          }
        />
      ) : (
        <FileList items={files} keyOf={(file) => `${file.status}:${file.oldPath ?? ""}:${file.path}`} render={(file) => fileLine(file)} />
      )}
    </section>
  );
}
