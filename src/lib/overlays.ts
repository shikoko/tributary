import { useEffect, type RefObject } from "react";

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
const OVER_A_VIEW = '[role="menu"], [role="dialog"], [aria-modal="true"]';

/**
 * Closes a view over the commit list with Esc, unless a menu or a dialog is open over it
 * (Esc closes that first) or, given the view's element, another view is on top of it.
 */
export function useCloseOnEscape(onClose: () => void, view?: RefObject<Element | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(OVER_A_VIEW)) return;
      if (view && !isTopView(view.current)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, view]);
}
