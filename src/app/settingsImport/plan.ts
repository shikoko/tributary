// What importing a file of settings does here, kind by kind, before it's done: what's added,
// what changes, and what will be written for the kinds that are ticked. Settings the file
// doesn't have, or that this version doesn't know, stay as they are.
import { APPEARANCE_KEY, type Appearance } from "../../lib/appearance";
import { CUSTOM_COMMANDS } from "../../lib/customCommands";
import { IDENTITIES } from "../../lib/identities";
import { PREFIX, staysHere } from "../../lib/settingsTransfer";
import { planLook } from "./appearance";
import { REMEMBERED, SETTINGS } from "./known";
import { addCommands, addIdentities, commandAdded, identityAdded } from "./lists";
import { planRepositories } from "./repositories";
import { KINDS, same, type Added, type Change, type Here, type KindId } from "./setting";

/** One kind of setting on the page. */
export interface ImportKind {
  id: KindId;
  added: Added[];
  changes: Change[];
}

/** How the window looks, for its picture. */
export interface Looks {
  appearance: Appearance;
  compact: boolean;
}

export interface ImportPlan {
  /** The kinds with something to import, in the page's order, ticked or not. */
  kinds: ImportKind[];
  /** What to store for the ticked ones, by key (without "tributary."). */
  writes: ReadonlyMap<string, unknown>;
  /** How many things those add, and how many settings they change. */
  added: number;
  changed: number;
  now: Looks;
  after: Looks;
  /** The appearance with every theme of the file in it, to draw them from. */
  withThemes: Appearance;
}

function parse(text: string | null | undefined): unknown {
  try {
    return typeof text === "string" ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

/** The changes there are: settings that share a name (every panel's width) are one. */
const once = (changes: Change[]) => changes.filter(({ label, from, to }, index) => from !== undefined || to !== undefined || changes.findIndex((change) => change.label === label) === index);

/** What importing `settings` (a file's) does, without the kinds in `off`. */
export function planImport(settings: Record<string, string>, here: Here, off: ReadonlySet<KindId>): ImportPlan {
  const file = new Map(Object.entries(settings).flatMap(([key, text]): [string, unknown][] => {
    const value = staysHere(key) ? undefined : parse(text);
    return value === undefined ? [] : [[key, value]];
  }));
  const stored = (key: string) => parse(here.storage.getItem(PREFIX + key));
  const on = (kind: KindId) => !off.has(kind);
  const kinds = new Map(KINDS.map((id): [KindId, ImportKind] => [id, { id, added: [], changes: [] }]));
  const writes = new Map<string, unknown>();
  const kindOf = (id: KindId) => kinds.get(id)!;

  const look = planLook(stored(APPEARANCE_KEY), file.get(APPEARANCE_KEY), { themes: on("themes"), appearance: on("appearance") }, here.systemDark);
  kindOf("themes").added = look.added;
  kindOf("appearance").changes = look.changes;
  if (!same(look.before, look.after)) writes.set(APPEARANCE_KEY, look.after);

  const commands = addCommands(stored(CUSTOM_COMMANDS), file.get(CUSTOM_COMMANDS), here.repositories);
  kindOf("commands").added = commands.added.map(commandAdded);
  if (on("commands") && commands.added.length > 0) writes.set(CUSTOM_COMMANDS, commands.all);
  const identities = addIdentities(stored(IDENTITIES), file.get(IDENTITIES));
  kindOf("identities").added = identities.added.map(identityAdded);
  if (on("identities") && identities.added.length > 0) writes.set(IDENTITIES, identities.all);

  for (const setting of SETTINGS) {
    if (!file.has(setting.key)) continue;
    const now = setting.read(stored(setting.key), setting.fallback) ?? setting.fallback;
    const next = setting.read(file.get(setting.key), now);
    if (next === undefined) continue;
    const changes = setting.changes(now as never, next as never, here);
    if (changes.length === 0) continue;
    kindOf(setting.kind).changes.push(...changes);
    if (on(setting.kind)) writes.set(setting.key, next);
  }

  const repositories = planRepositories(file, stored, here.repositories);
  kindOf("repositories").changes = repositories.changes;
  if (on("repositories")) for (const [key, value] of repositories.writes) writes.set(key, value);

  // Along with something, not on its own.
  if (writes.size > 0) {
    for (const { key, keep } of REMEMBERED) {
      const was = stored(key);
      const kept = file.has(key) ? keep(file.get(key), was) : undefined;
      if (kept !== undefined && !same(kept, was)) writes.set(key, kept);
    }
  }

  const listed = [...kinds.values()].map((kind) => ({ ...kind, changes: once(kind.changes) })).filter((kind) => kind.added.length > 0 || kind.changes.length > 0);
  const ticked = listed.filter((kind) => on(kind.id));
  const compact = stored("rows.compact") === true;
  return {
    kinds: listed,
    writes,
    added: ticked.reduce((count, kind) => count + kind.added.length, 0),
    changed: ticked.reduce((count, kind) => count + changeCount(kind), 0),
    now: { appearance: look.before, compact },
    after: { appearance: look.after, compact: writes.has("rows.compact") ? writes.get("rows.compact") === true : compact },
    withThemes: look.whole,
  };
}

/** How many of a kind's settings change (not those that stay after all). */
export const changeCount = (kind: ImportKind) => kind.changes.filter((change) => change.stays === undefined).length;

