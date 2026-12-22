import { useEffect, useRef, type RefObject } from "react";

/**
 * Whether `view` is the one on top of the views over the commit list (a file's changes, a
 * pull request, the team…): they're all `.diff-view`s at the same height, so the last one
 * is on top. Only that one answers the keyboard, like Esc.
 */
export function isTopView(view: Element | null): boolean {
  const views = document.querySelectorAll(".diff-view");
  return views.length > 0 && views[views.length - 1] === view;
}

/** What can be open over a view, which Esc closes first: a menu or a dialog. */
export const OVER_A_VIEW = '[role="menu"], [role="dialog"], [aria-modal="true"]';

/** Files are selected among your changes: Esc lets go of them before it closes a view beside them. */
export const filesAreSelected = () => document.querySelector("[data-files-selected]") !== null;

/**
 * Closes a view over the commit list with Esc, unless a menu or a dialog is open over it
 * (Esc closes that first), files are selected beside it (Esc lets go of those first) or,
 * given the view's element, another view is on top of it.
 */
export function useCloseOnEscape(onClose: () => void, view?: RefObject<Element | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(OVER_A_VIEW) || filesAreSelected()) return;
      if (view && !isTopView(view.current)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, view]);
}

/**
 * Keys that do something in the view `inside` is in: while it's the one on top, with no menu
 * or dialog over it, and not while typing. Each is as `event.key` gives it, in lower case,
 * like "1" or "e", with "alt+" before it for one with Alt (⌥).
 */
export function useViewKeys(inside: RefObject<Element | null>, keys: Record<string, (() => void) | undefined>) {
  const latest = useRef(keys);
  useEffect(() => {
    latest.current = keys;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.repeat) return;
      const typing = (event.target as HTMLElement | null)?.closest?.('textarea, select, [contenteditable], input:not([type="checkbox"])');
      if (typing || document.querySelector(OVER_A_VIEW) || !isTopView(inside.current?.closest(".diff-view") ?? null)) return;
      const act = latest.current[`${event.altKey ? "alt+" : ""}${event.key.toLowerCase()}`];
      if (!act) return;
      event.preventDefault();
      event.stopPropagation();
      act();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [inside]);
}
