// Choosing lines of your own changes to stage, unstage or discard: by clicking their
// numbers (DiffLines.tsx), or by selecting their text. The bar over the changes (LineBar.tsx)
// and the keys S, U and R then do it.
import { useCallback, useRef, useState, type RefObject } from "react";
import type { Action, Hunk, LineMode } from "../../api";
import { changedKeys, chosenIn, hunksWith, linesOf, modeForKey, NOTHING_CHOSEN, readAgain, type Chosen } from "../../lib/lineSelection";
import type { LinePicking } from "./DiffLines";
import { letGoOfText, selectedText, useSelectedText } from "./useSelectedText";

interface Options {
  /** Which changes these are, and their hunks once they're read. */
  changes: string;
  hunks: Hunk[] | null;
  /** The file they're in. */
  path: string;
  /** Your unstaged or staged changes; null for a commit's, whose lines can't be chosen. */
  side: "staged" | "unstaged" | null;
  /** Why lines can't be chosen here, if they can't. */
  notPickable: string | null;
  /** What shows the changes. */
  body: RefObject<HTMLElement | null>;
  run: (action: Action) => void | Promise<unknown>;
  notify?: (text: string) => void;
}

export function useLineChoice({ changes, hunks, path, side, notPickable, body, run, notify }: Options) {
  // The lines chosen by their numbers, with the changes they were chosen in.
  const [chosen, setChosen] = useState<Chosen>(NOTHING_CHOSEN);
  const selected = chosenIn(chosen, changes, hunks);
  const [applying, setApplying] = useState(false);
  const pickable = side !== null && !notPickable;
  // The ones that text is selected in come before those.
  const inText = useSelectedText(body, pickable ? hunks : null);

  const apply = async (mode: LineMode, keys: Iterable<string>) => {
    // Once they're staged, the same place has other lines.
    letGoOfText();
    setApplying(true);
    try {
      await run({ kind: "applyLines", file: path, mode, ...linesOf(keys) });
    } finally {
      setApplying(false);
    }
  };

  const picking: LinePicking | undefined = pickable
    ? {
        side,
        selected,
        onSelect: (lines) => {
          letGoOfText();
          setChosen({ key: changes, hunks, lines });
        },
        onApply: (mode, keys) => void apply(mode, keys),
        busy: applying,
      }
    : undefined;

  /** Let go of the selected text, or else the chosen lines. False when there are none. */
  const letGo = (): boolean => {
    if (inText.length > 0) letGoOfText();
    else if (selected.size > 0) setChosen(NOTHING_CHOSEN);
    else return false;
    return true;
  };

  /** S, U or R pressed: do that to the chosen lines, or with Shift to all of their hunks. False when it's for something else. */
  const applyByKey = (event: KeyboardEvent): boolean => {
    const mode = side && !event.repeat && !applying ? modeForKey(event, side) : null;
    if (!mode || !hunks) return false;
    const text = selectedText(body.current, hunks);
    const byText = text.hunks.length > 0;
    if (notPickable) {
      if (byText) notify?.(notPickable);
      return byText;
    }
    const lines = byText ? text.keys : [...selected];
    const keys = event.shiftKey ? changedKeys(byText ? text.hunks : hunksWith(hunks, selected)) : lines;
    if (keys.length === 0) return false;
    void apply(mode, keys);
    return true;
  };

  // For listeners, which outlive a render: always what these do now.
  const latest = useRef({ letGo, applyByKey });
  latest.current = { letGo, applyByKey };

  return {
    picking,
    /** The bar's: which lines are chosen, if any are. */
    bar: side && pickable && (inText.length > 0 || selected.size > 0)
      ? { side, count: inText.length || selected.size, by: inText.length > 0 ? ("text" as const) : ("numbers" as const), onApply: (mode: LineMode) => void apply(mode, inText.length > 0 ? inText : selected), onLetGo: () => void letGo(), busy: applying }
      : null,
    latest,
    /** Other changes are being read: lines chosen in another file's are let go. */
    reading: useCallback((changes: string) => setChosen((was) => (was.key === changes ? was : NOTHING_CHOSEN)), []),
    /**
     * They were read. Read again (coming back to the window, a file saved elsewhere, lines
     * staged), the chosen lines that are still there, just as they were, stay chosen.
     */
    read: useCallback((changes: string, hunks: Hunk[]) => setChosen((was) => readAgain(was, changes, hunks)), []),
  };
}
