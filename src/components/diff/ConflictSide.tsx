import { useEffect, useState } from "react";
import { conflictCommits, type ConflictSides, type SideCommit } from "../../api";
import { relativeTime } from "../../lib/format";
import { whileCurrent } from "../../lib/whileCurrent";
import { keepFailure } from "../../lib/problems";
import { Button } from "../ui/Button";
import { t } from "../../i18n";

const NOBODY: ConflictSides = { mine: null, theirs: null, conflicts: [] };

/**
 * Who changed `file` on each side of a conflict, and each of its conflicts in its `text`:
 * nobody until that's known.
 */
export function useConflictCommits(repoPath: string, file: string, text?: string): ConflictSides {
  const [sides, setSides] = useState(NOBODY);
  useEffect(() => {
    setSides(NOBODY);
    return whileCurrent(conflictCommits(repoPath, file), setSides, keepFailure("finding who changed a conflicted file"));
  }, [repoPath, file, text]);
  return sides;
}

interface KeyButtonProps {
  label: string;
  keyName: string;
  title?: string;
  disabled?: boolean;
  /** For one that's chosen or not: whether it is. */
  pressed?: boolean;
  onClick: () => void;
}

/** A button that a key does too, with the key on it. */
export function KeyButton({ label, keyName, title, disabled, pressed, onClick }: KeyButtonProps) {
  return (
    <Button
      kind="outline"
      size="small"
      className={`conflict-button${pressed ? " on" : ""}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={pressed}
      aria-keyshortcuts={keyName}
    >
      <span className="button-label">{label}</span>
      <kbd className="conflict-key" aria-hidden="true">
        <span className="chip-text">{keyName}</span>
      </kbd>
    </Button>
  );
}

interface HeadProps {
  side: "mine" | "theirs";
  /** What the side is called, like "main". */
  name: string;
  /** The commit it comes from, once that's known. */
  commit: SideCommit | null;
  /** The button that takes it. */
  children?: React.ReactNode;
}

/** The top of one side of a conflict: whose it is, a button to take it, and the commit it comes from. */
export function ConflictSideHead({ side, name, commit, children }: HeadProps) {
  const by = commit && t("conflictSide.summaryAuthorWhen", { summary: commit.summary, author: commit.author, when: relativeTime(commit.time) });
  return (
    <>
      <div className="conflict-side-head">
        <span className="conflict-side-name" title={name}>
          {side === "mine" ? t("conflictList.mine") : t("conflictList.theirs")} <span>{name}</span>
        </span>
        {children}
      </div>
      {/* Its room is kept while it's read, so what's under it stays put. */}
      <div className="conflict-side-commit" title={by ?? undefined}>
        {by ?? "\u00a0"}
      </div>
    </>
  );
}
