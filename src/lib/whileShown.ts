// Asking a site for news on a timer, only while the window shows: minimised, or hidden behind
// another (on macOS), it saves the requests and the battery, and catches up as it shows again.

/** What `everyWhileShown` needs of the document: whether it's hidden, and its visibilitychange. */
export type Shown = Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;

/**
 * Runs `run` every `ms` while the window shows, and once as soon as it shows again after being
 * hidden. Returns what stops it. (`run` decides itself whether it's too soon to ask again.)
 */
export function everyWhileShown(run: () => void, ms: number, shown: Shown = document): () => void {
  const timer = window.setInterval(() => {
    if (!shown.hidden) run();
  }, ms);
  const onChange = () => {
    if (!shown.hidden) run();
  };
  shown.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(timer);
    shown.removeEventListener("visibilitychange", onChange);
  };
}
