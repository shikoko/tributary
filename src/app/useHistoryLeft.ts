import { useEffect, useState, type RefObject } from "react";

/**
 * Where the history starts across the window, for the search box to start there too. It moves
 * with the sidebar (shown, hidden, a strip, resized) and the window. `again` is what draws
 * another pane when it changes.
 */
export function useHistoryLeft(centerPane: RefObject<HTMLElement | null>, again: unknown): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const pane = centerPane.current;
    if (!pane) return;
    const measure = () => setLeft(Math.round(pane.getBoundingClientRect().left));
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    // And once a side panel beside it has finished opening: WebKit can leave its last step out
    // of what it observes, which left the search box a couple of pixels off.
    const workspace = pane.parentElement;
    const ended = (event: Event) => {
      if ((event.target as Element).parentElement === workspace) measure();
    };
    workspace?.addEventListener("animationend", ended);
    return () => {
      observer.disconnect();
      workspace?.removeEventListener("animationend", ended);
    };
  }, [centerPane, again]);
  return left;
}
