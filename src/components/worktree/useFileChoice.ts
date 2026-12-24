// The files selected among your changes (lib/fileSelection.ts), and the keys that act on
// them: S, U and R, as for lines chosen in a file's changes, and Esc to let go of them.
import { useEffect, useRef, useState } from "react";
import type { DiffSource, FileChange, WorktreeStatus } from "../../api";
import { filesModeForKey, NO_FILES, pickAll, pickFile, stillListed, type FilesMode, type Place, type Side } from "../../lib/fileSelection";
import { OVER_A_VIEW } from "../../lib/overlays";
import type { SelectHow } from "../../lib/selection";

/** One list's selected files, and selecting others in it. */
export interface FilePicking {
  chosen: ReadonlySet<string>;
  /** The row `key` was clicked, in a list with these rows. */
  onPick: (places: Place[], key: string, how: SelectHow) => void;
  onPickAll: (places: Place[]) => void;
}

interface Options {
  status: Pick<WorktreeStatus, "staged" | "unstaged">;
  /** The files listed, which a filter can leave some out of: only those are selected. */
  listed: Record<Side, FileChange[]>;
  isShown: (path: string, source: DiffSource) => boolean;
  onApply: (mode: FilesMode, files: FileChange[], side: Side) => void;
}

const NONE: ReadonlySet<string> = new Set();

export function useFileChoice({ status, listed, isShown, onApply }: Options) {
  const [selection, setSelection] = useState(NO_FILES);
  const { side } = selection;
  // Staged, stashed or changed back, they aren't in the list any more.
  useEffect(() => setSelection((current) => stillListed(current, status[current.side])), [status]);
  const files = selection.paths ? listed[side].filter((file) => selection.paths!.has(file.path)) : [];
  const chosen = new Set(files.map((file) => file.path));
  const letGo = () => setSelection(NO_FILES);

  const latest = useRef({ files, side, letGo, onApply });
  useEffect(() => {
    latest.current = { files, side, letGo, onApply };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { files, side, letGo, onApply } = latest.current;
      if (files.length === 0 || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return;
      const typing = (event.target as HTMLElement | null)?.closest?.('textarea, select, [contenteditable], input:not([type="checkbox"])');
      if (typing || document.querySelector(OVER_A_VIEW)) return;
      // Lines chosen in a file's changes, or text selected in them, come first.
      if (document.querySelector(".diff-view .line-bar")) return;
      if (event.key === "Escape") letGo();
      else {
        const mode = files.length > 1 && !textSelectedInChanges() ? filesModeForKey(event, side) : null;
        if (!mode) return;
        onApply(mode, files, side);
      }
      event.preventDefault();
      // Nor the views open beside the list, which listen on the window too and would close.
      event.stopImmediatePropagation();
    };
    // Before the app's own shortcuts, so Esc lets go of them first.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  /** Selecting in one list. */
  const picking = (of: Side): FilePicking => ({
    chosen: of === side ? chosen : NONE,
    onPick: (places, key, how) =>
      setSelection((current) => {
        const shown = places.find((place) => isShown(place.key, { kind: of }));
        return pickFile(current, of, places, key, how, shown?.key ?? null);
      }),
    onPickAll: (places) => setSelection((current) => pickAll(current, of, places)),
  });
  return { side, files, picking, letGo };
}

export type FileChoice = ReturnType<typeof useFileChoice>;

function textSelectedInChanges(): boolean {
  const selection = document.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.anchorNode?.parentElement?.closest(".diff-view"));
}
