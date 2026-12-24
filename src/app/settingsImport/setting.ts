// One setting, as importing sees it: whether the file's value is one this version knows, and
// what changes with it, in words.
import type { InstalledApp } from "../../api";
import { list, t } from "../../i18n";

/** The kinds of settings, in the order the page lists them: what's added first. */
export const KINDS = ["themes", "commands", "identities", "appearance", "commitList", "sidebar", "general", "accounts", "forks", "fetching", "history", "files", "diffs", "ai", "layout", "repositories"] as const;
export type KindId = (typeof KINDS)[number];

/** Something the file has that isn't here: a theme, a custom command, an identity. */
export interface Added {
  id: string;
  name: string;
  /** What it does, in a sentence. */
  detail?: string;
  /** A command line. */
  code?: string;
}

/** A setting that's different in the file. */
export interface Change {
  label: string;
  /** What it is now and what it becomes. Neither, for something words can't say (how wide a panel is). */
  from?: string;
  to?: string;
  /** The colours those are, to show beside them. */
  colours?: { from: string; to: string };
  /** Why it stays as it is after all, instead. */
  stays?: string;
}

/** What importing depends on, on this computer. */
export interface Here {
  storage: Storage;
  /** The folders of the repositories known here. */
  repositories: string[];
  /** The editors and terminals installed here (none until they've been looked for). */
  apps: InstalledApp[];
  /** The system is in its dark mode. */
  systemDark: boolean;
}

export interface Setting {
  key: string;
  kind: KindId;
  /** What it is while nothing's been chosen. */
  fallback: unknown;
  /** `value` (from the file, or stored here as `here`) as this version keeps it: undefined when it isn't one it knows. */
  read: (value: unknown, here: unknown) => unknown;
  /** What changes, going from one value to another: nothing when they come to the same. */
  changes: (from: never, to: never, here: Here) => Change[];
}

/** A setting with its values' type checked where it's made. */
export const setting = <T>(entry: Omit<Setting, "fallback" | "read" | "changes"> & { fallback: T; read: (value: unknown, here: T) => T | undefined; changes: (from: T, to: T, here: Here) => Change[] }) => entry as unknown as Setting;

export const onOff = (on: boolean) => (on ? t("settingsImport.on") : t("settingsImport.off"));
export const names = (items: readonly string[]) => (items.length > 0 ? list(items) : t("common.none"));
/** The same, whatever order an object's parts are in. */
export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a, b] as Record<string, unknown>[];
  return Object.keys(x).length === Object.keys(y).length && Object.keys(x).every((key) => key in y && same(x[key], y[key]));
};
export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
export const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

/** The change from `from` to `to`, if they read differently. */
export const said = (label: string, from: string, to: string): Change[] => (from === to ? [] : [{ label, from, to }]);

/** On or off. `shown` when the switch in Settings says it the other way round. */
export const toggle = (kind: KindId, key: string, label: string, fallback: boolean, shown = (on: boolean) => on) =>
  setting<boolean>({
    key,
    kind,
    fallback,
    read: (value) => (typeof value === "boolean" ? value : undefined),
    changes: (from, to) => said(label, onOff(shown(from)), onOff(shown(to))),
  });

/** One of `options`, with what Settings calls each. */
export const choice = (kind: KindId, key: string, label: string, fallback: string, options: Record<string, string>) =>
  setting<string>({
    key,
    kind,
    fallback,
    read: (value) => (typeof value === "string" && Object.keys(options).includes(value) ? value : undefined),
    changes: (from, to) => said(label, options[from], options[to]),
  });

/** A number, said as `say` does. */
export const amount = (kind: KindId, key: string, label: string, fallback: number, say: (value: number) => string) =>
  setting<number>({
    key,
    kind,
    fallback,
    read: (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined),
    changes: (from, to) => said(label, say(from), say(to)),
  });

/** A list of things of yours: the file's are added to the ones here. */
export const gathered = (kind: KindId, key: string, label: string, say: (items: string[]) => string, tidy = (item: string) => item) =>
  setting<string[]>({
    key,
    kind,
    fallback: [],
    read: (value, here) => (isStrings(value) ? [...new Set([...here, ...value].map(tidy))] : undefined),
    changes: (from, to) => said(label, say([...new Set(from.map(tidy))]), say(to)),
  });

/** Something words can't say, like how wide a panel is: only that it changes. */
export const unsaid = <T>(kind: KindId, key: string, label: string, fallback: T, valid: (value: unknown) => boolean) =>
  setting<T>({
    key,
    kind,
    fallback,
    read: (value) => (valid(value) ? (value as T) : undefined),
    changes: (from, to) => (same(from, to) ? [] : [{ label }]),
  });
