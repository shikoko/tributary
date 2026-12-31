// The changed lines that text is selected in, to stage, unstage or discard them (the bar
// for chosen lines comes up for them too, see LineBar.tsx).
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Hunk } from "../../api";
import { wholeLines } from "../../lib/diffCopy";
import { keysAt } from "../../lib/lineSelection";
import { selectionIn } from "./diffSelection";

/** The lines a selection reaches: the changed ones' keys (lib/lineSelection.ts), and the hunks they're all in. */
export interface SelectedText {
  keys: string[];
  hunks: Hunk[];
}

const NOTHING: SelectedText = { keys: [], hunks: [] };

/** The lines selected now in the changes `hunks`, which `body` shows. */
export function selectedText(body: HTMLElement | null, hunks: Hunk[] | null): SelectedText {
  const root = body?.querySelector<HTMLElement>(".diff-lines");
  const lines = root && hunks ? wholeLines(selectionIn(root)) : [];
  if (!hunks || lines.length === 0) return NOTHING;
  return { keys: keysAt(hunks, lines), hunks: hunks.filter((_, index) => lines.some((line) => line.hunk === index)) };
}

/** Lets go of the selected text. */
export function letGoOfText() {
  document.getSelection()?.removeAllRanges();
}

/**
 * The changed lines that text is selected in, as the selection changes. While it's being
 * dragged out there are none yet: the bar would come up under the pointer.
 */
export function useSelectedText(body: RefObject<HTMLElement | null>, hunks: Hunk[] | null): string[] {
  const [keys, setKeys] = useState<string[]>(NOTHING.keys);
  /** Whether it's being dragged out. Kept when the changes are loaded again meanwhile. */
  const pressed = useRef(false);
  useEffect(() => {
    const read = () => {
      const next = pressed.current ? NOTHING.keys : selectedText(body.current, hunks).keys;
      setKeys((was) => (was.length === next.length && was.every((key, index) => key === next[index]) ? was : next));
    };
    const press = (event: PointerEvent) => {
      pressed.current = event.button === 0 && event.target instanceof Element && event.target.closest(".diff-lines") !== null;
      read();
    };
    const release = () => {
      pressed.current = false;
      read();
    };
    read();
    document.addEventListener("selectionchange", read);
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    return () => {
      document.removeEventListener("selectionchange", read);
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
    };
  }, [body, hunks]);
  return keys;
}
