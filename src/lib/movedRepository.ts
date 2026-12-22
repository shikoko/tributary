// A repository opened by one path that's another from now on: a link on a Windows drive that
// leads into WSL (C:\sources\notebook) opens the repository where it leads
// (\\wsl.localhost\Debian\home\sam\notebook). What was kept under the link's path (its tab,
// its place in the recent repositories, its pins and other settings, the commit message being
// written) goes along.
import type { RepoSnapshot } from "../api";
import { storedElsewhere } from "./settings";

const PREFIX = "tributary.";

/** Whether `path` is written as one inside WSL. */
const inWsl = (path: string) => /^[\\/]{2}(\?[\\/]unc[\\/])?wsl(\$|\.localhost)[\\/]/i.test(path);

/** Whether `next`, opened by `path`, was reached through a link that leads into WSL. */
export function openedThroughLink(path: string, next: Pick<RepoSnapshot, "path" | "wsl">): boolean {
  return Boolean(next.wsl) && path !== next.path && !inWsl(path);
}

/** `value` with the path `from` written `to` wherever it is, and nothing listed twice for it. */
function rewritten(value: unknown, from: string, to: string): unknown {
  if (value === from) return to;
  if (Array.isArray(value)) {
    const items = value.map((item) => rewritten(item, from, to));
    if (items.every((item, index) => item === value[index])) return value;
    const pathOf = (item: unknown) => (typeof item === "string" ? item : (item as { path?: unknown } | null)?.path);
    // A tab or a recent repository by each of the two paths: the first one stays.
    const first = items.findIndex((item) => pathOf(item) === to);
    return items.filter((item, index) => pathOf(item) !== to || index === first);
  }
  if (typeof value !== "object" || value === null) return value;
  const entries = Object.entries(value);
  // What's kept by path stays as it is for `to`, when there's something for it already.
  const next = entries.map(([key, item]) => [key === from && !(to in value) ? to : key, rewritten(item, from, to)] as const);
  return next.every(([key, item], index) => key === entries[index][0] && item === entries[index][1]) ? value : Object.fromEntries(next);
}

/** Everything kept for the repository at `from`, kept for `to` instead. What's there for `to` already stays. */
export function moveRepository(from: string, to: string, storage: Storage = localStorage) {
  try {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key) => key?.startsWith(PREFIX));
    for (const key of keys as string[]) {
      const value = storage.getItem(key);
      if (value === null) continue;
      // A setting of its own: "tributary.pins:C:\sources\notebook", "tributary.place.C:\…".
      if (key.endsWith(`:${from}`) || key.endsWith(`.${from}`)) {
        const target = key.slice(0, -from.length) + to;
        if (storage.getItem(target) !== null) continue;
        storage.setItem(target, value);
        storage.removeItem(key);
        continue;
      }
      // Or in one with others: open tabs, workspaces, recent repositories, custom commands.
      if (!value.includes(JSON.stringify(from).slice(1, -1))) continue;
      const before: unknown = JSON.parse(value);
      const after = rewritten(before, from, to);
      if (after === before) continue;
      storage.setItem(key, JSON.stringify(after));
      storedElsewhere(key.slice(PREFIX.length), after);
    }
  } catch {
    // Storage can be unavailable; the repository just starts afresh by its new path.
  }
}
