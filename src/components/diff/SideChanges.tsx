import { useEffect, useMemo, useState } from "react";
import { fileDiff, type FileDiff } from "../../api";
import type { Side } from "../../lib/conflicts";
import { describeSizes } from "../../lib/media";
import { languageFor } from "../../lib/syntax";
import { whileCurrent } from "../../lib/whileCurrent";
import { Loader } from "../Loader";
import { DiffLines } from "./DiffLines";
import { DiffMedia } from "./DiffMedia";
import { t } from "../../i18n";

/** What `side` of a conflict changed in the file, from before either side touched it. */
export function SideChanges({ repoPath, path, side, version }: { repoPath: string; path: string; side: Side; version: unknown }) {
  const [diff, setDiff] = useState<FileDiff | { error: string } | null>(null);
  useEffect(
    () => whileCurrent(fileDiff(repoPath, { kind: "conflict", from: "base", to: side }, path), setDiff, (e) => setDiff({ error: String(e) })),
    [repoPath, path, side, version],
  );
  const language = useMemo(() => languageFor(path), [path]);
  if (!diff) return <Loader size={48} title={t("deletedConflict.readingTheFile")} />;
  if ("error" in diff) return <div className="conflict-deleted">{diff.error}</div>;
  if (diff.media) return <DiffMedia diff={diff} media={diff.media} />;
  if (diff.hunks.length === 0) return <div className="conflict-deleted">{describeSizes(diff)}</div>;
  return <DiffLines hunks={diff.hunks} language={language} wrap />;
}
