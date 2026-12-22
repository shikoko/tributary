// Telling changes made outside Tributary from its own. The watcher (src-tauri/src/watch.rs)
// reports both, with when they were: what was read since has them already.
import type { RepoChanged } from "../api";

/** When the files (or what's staged of them) last changed, and the rest of the repository (milliseconds since 1970). */
export type Changed = Pick<RepoChanged, "files" | "history">;

/** When reading what's on screen began: the uncommitted changes, which are also read on their own, and the rest. */
export interface ReadAt {
  files: number;
  history: number;
}

const later = (a: number | null, b: number | null) => (a === null || b === null ? (a ?? b) : Math.max(a, b));

/** Two reports as one. */
export const together = (one: Changed | null, other: Changed): Changed =>
  one ? { files: later(one.files, other.files), history: later(one.history, other.history) } : { files: other.files, history: other.history };

/** Whether `changed` can have something that isn't on screen: it changed after reading that began (or in the same millisecond). */
export const isNews = ({ files, history }: Changed, read: ReadAt) =>
  (files !== null && files >= read.files) || (history !== null && history >= read.history);
