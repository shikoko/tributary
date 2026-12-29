import { useContext, useMemo, useState } from "react";
import type { ActorName, FileChange } from "../api";
import { FILTER_FROM, filterFiles } from "../lib/fileFilter";
import { FileSizesShown } from "../lib/fileSizes";
import { sortFiles, sortFor, useFileSort } from "../lib/fileSort";
import { fileTreeRows, isFolderRow } from "../lib/fileTree";
import { FileLine, FolderLine } from "./FileLine";
import { FileFilter, FileList } from "./FileList";
import { useFilesLayout } from "./FilesLayoutSwitch";
import { t } from "../i18n";

interface Props {
  files: FileChange[];
  /** Unreal actors among them, named as they are in the editor, by path. */
  actors: ReadonlyMap<string, ActorName>;
  /** What a long list is narrowed down to. */
  query: string;
  onQuery: (query: string) => void;
  onOpenFile: (file: FileChange) => void;
  isShown: (path: string) => boolean;
  /** How many comments each file has on its lines, in a pull request. */
  comments?: ReadonlyMap<string, number> | null;
}

/**
 * The files that differ between two commits, as a list or in their folders (whichever is
 * chosen for every list of files), with a filter over a long one. Every folder starts open:
 * give it a `key`, so another comparison starts afresh.
 */
export function ComparedFiles({ files, actors, query, onQuery, onOpenFile, isShown, comments }: Props) {
  const [layout] = useFilesLayout();
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const toggleFolder = (path: string) =>
    setClosed((now) => {
      const next = new Set(now);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  const long = files.length > FILTER_FROM;
  const sizes = useContext(FileSizesShown)?.of;
  const [chosenSort] = useFileSort();
  const sort = sortFor(chosenSort, files.length);
  const shown = useMemo(() => sortFiles(long && query.trim() ? filterFiles(files, query, actors) : files, sort, sizes), [long, files, query, actors, sort, sizes]);
  const rows = useMemo(() => (layout === "tree" ? fileTreeRows(shown, closed, sizes, sort) : null), [layout, shown, closed, sizes, sort]);
  const keyOf = (file: FileChange) => `${file.status}:${file.oldPath ?? ""}:${file.path}`;
  const fileLine = (file: FileChange, depth?: number) => <FileLine file={file} depth={depth} onOpen={onOpenFile} shown={isShown(file.path)} comments={comments?.get(file.path)} />;
  return (
    <>
      {long && <FileFilter value={query} onChange={onQuery} shown={shown.length} total={files.length} />}
      {rows ? (
        <FileList
          items={rows}
          isFolder={isFolderRow}
          keyOf={(row) => (row.kind === "folder" ? `folder:${row.path}` : keyOf(row.file))}
          render={(row) => (row.kind === "folder" ? <FolderLine row={row} onToggle={() => toggleFolder(row.path)} /> : fileLine(row.file, row.depth))}
        />
      ) : (
        <FileList items={shown} keyOf={keyOf} render={(file) => fileLine(file)} />
      )}
      {shown.length === 0 && <div className="muted">{t("common.noFilesMatchQuery", { query: query.trim() })}</div>}
    </>
  );
}
