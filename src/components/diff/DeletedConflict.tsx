import { useEffect, useMemo, useRef, useState } from "react";
import type { Action, ConflictedFile, FileDiff } from "../../api";
import { fileDiff } from "../../api";
import { sideHasIt } from "../../lib/conflictedFiles";
import { describeSizes } from "../../lib/media";
import { useViewKeys } from "../../lib/overlays";
import { languageFor } from "../../lib/syntax";
import { whileCurrent } from "../../lib/whileCurrent";
import { TrashIcon } from "../Icons";
import { Loader } from "../Loader";
import { ConflictSideHead, KeyButton, useConflictCommits } from "./ConflictSide";
import { DiffLines } from "./DiffLines";
import { DiffMedia } from "./DiffMedia";
import { t } from "../../i18n";

type Side = "mine" | "theirs";
const SIDES: Side[] = ["mine", "theirs"];

interface Props {
  repoPath: string;
  conflict: ConflictedFile;
  /** What the two sides are called, like "main" and "feature/sync". */
  mine: string;
  theirs: string;
  /** Changes when the repository reloads. */
  version: unknown;
  run: (action: Action) => void | Promise<unknown>;
}

/** What each side did, in a sentence. */
function headline(conflict: ConflictedFile, mine: string, theirs: string): string {
  switch (conflict.kind) {
    case "mineDeleted":
      return t("deletedConflict.youDeletedThisFileAndTheirsChangedIt", { theirs });
    case "theirsDeleted":
      return t("deletedConflict.youChangedThisFileAndTheirsDeletedIt", { theirs });
    case "onlyMine":
      return t("deletedConflict.onlySideHasThisFile", { side: mine });
    case "onlyTheirs":
      return t("deletedConflict.onlySideHasThisFile", { side: theirs });
    default:
      return t("deletedConflict.bothSidesDeletedThisFile");
  }
}

/**
 * A conflicted file that one side deleted and the other changed: what changed in it, beside
 * who deleted it, to keep the file or delete it.
 */
export function DeletedConflict({ repoPath, conflict, mine, theirs, version, run }: Props) {
  const view = useRef<HTMLDivElement>(null);
  const commits = useConflictCommits(repoPath, conflict.path);
  const [saving, setSaving] = useState(false);
  const take = async (keep: Side) => {
    if (saving) return;
    setSaving(true);
    try {
      await run({ kind: "resolveConflicts", paths: [conflict.path], keep });
    } finally {
      setSaving(false);
    }
  };
  useViewKeys(view, { 1: () => void take("mine"), 2: () => void take("theirs") });
  return (
    <div className="conflict-whole" ref={view}>
      <h3 className="conflict-headline">{headline(conflict, mine, theirs)}</h3>
      <div className="conflict-whole-sides">
        {SIDES.map((side, index) => {
          const has = sideHasIt(conflict, side);
          return (
            <section key={side} className={`conflict-whole-side ${side}`}>
              <ConflictSideHead side={side} name={side === "mine" ? mine : theirs} commit={commits[side]}>
                <KeyButton label={has ? t("conflictList.keepTheFile") : t("conflictList.deleteIt")} keyName={String(index + 1)} disabled={saving} onClick={() => void take(side)} />
              </ConflictSideHead>
              {has ? (
                <WhatChanged repoPath={repoPath} path={conflict.path} side={side} version={version} />
              ) : (
                <div className="conflict-deleted">
                  <TrashIcon size={18} />
                  <span>{t("deletedConflict.deletedHere")}</span>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** What `side` changed in the file, from before either side touched it. */
function WhatChanged({ repoPath, path, side, version }: { repoPath: string; path: string; side: Side; version: unknown }) {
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
