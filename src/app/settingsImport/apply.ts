// Importing the settings that were chosen, and undoing it. The window reloads after both, as
// everything reads its settings when it starts, so what to put back is kept in between (and
// what the message then says).
import { PREFIX } from "../../lib/settingsTransfer";
import type { ImportPlan } from "./plan";

const UNDO_KEY = `${PREFIX}settingsImport.undo`;

/** What was just done, kept until the window has reloaded. */
export type Done = { undone: true } | { undone?: false; added: number; changed: number; /** What each setting was (null: not set), by its whole key. */ before: Record<string, string | null> };

function put(values: Record<string, string | null>, storage: Storage) {
  for (const [key, value] of Object.entries(values)) {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  }
}

/** Remember what was done, for the message after reloading. Without room for it, there's no message, and no Undo. */
function remember(done: Done, storage: Storage) {
  try {
    storage.setItem(UNDO_KEY, JSON.stringify(done));
  } catch {
    // What was imported matters more.
  }
}

/** Store what `plan` imports: all of it, or (when there's no room, say) none of it, and throw why. */
export function applyImport({ writes, added, changed }: Pick<ImportPlan, "writes" | "added" | "changed">, storage: Storage) {
  const next = Object.fromEntries([...writes].map(([key, value]) => [PREFIX + key, JSON.stringify(value)]));
  const before = Object.fromEntries(Object.keys(next).map((key) => [key, storage.getItem(key)]));
  try {
    put(next, storage);
  } catch (error) {
    put(before, storage);
    throw error;
  }
  remember({ added, changed, before }, storage);
}

/** Put the settings back as they were before `done`. */
export function undoImport(done: Extract<Done, { before: unknown }>, storage: Storage) {
  put(done.before, storage);
  remember({ undone: true }, storage);
}

/** What was done just before the window reloaded, if anything was. */
export function readDone(storage: Storage): Done | null {
  try {
    return JSON.parse(storage.getItem(UNDO_KEY) ?? "null") as Done | null;
  } catch {
    return null;
  }
}

/** It's been said: the next time the window opens, there's nothing to say. */
export function forgetDone(storage: Storage) {
  try {
    storage.removeItem(UNDO_KEY);
  } catch {
    // Storage can be unavailable.
  }
}
