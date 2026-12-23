import type { FileChange, FileSize } from "../api";
import { isLargeOutsideLfs, totalSize, type FileSizes } from "../lib/fileSizes";
import { formatBytes } from "../lib/format";
import { t } from "../i18n";
import { WarningIcon } from "./Icons";

/**
 * How big a changed file is, below its name: "2.7 MB → 3.1 MB" when the change made it bigger
 * or smaller, struck through when it's deleted, and amber when it's big and Git LFS doesn't
 * store it (`large`: from how many bytes on).
 */
export function ShownSize({ name, size, large }: { name: string; size: FileSize; large: number }) {
  const before = size.before === null ? null : formatBytes(size.before);
  const now = size.after === null ? null : formatBytes(size.after);
  const heavy = isLargeOutsideLfs(size, large);
  // A change too small to see in the words has one size.
  const changed = before !== null && now !== null && before !== now;
  return (
    <span className={`file-size${heavy ? " heavy" : ""}`} title={heavy && now ? t("changeWarnings.basenameSizeIsntStoredWithGit", { baseName: name, size: now }) : undefined}>
      {heavy && <WarningIcon size={12} />}
      {changed && <span className="was">{before} →</span>}
      {now ?? <s>{before}</s>}
    </span>
  );
}

/** " · 307 MB" after how many files there are: how big they are together. `alone`: without the dot. */
export function FilesTotal({ files, sizes, alone }: { files: readonly FileChange[]; sizes: FileSizes | null; alone?: boolean }) {
  const total = totalSize(files, sizes);
  return total > 0 ? <span className="files-total">{`${alone ? "" : " · "}${formatBytes(total)}`}</span> : null;
}
