// Each repository's own settings: its pinned, hidden and protected branches and its issue
// tracker. They go to the repository with the same folder name here; those of a repository
// that hasn't been opened here are kept for when it is, in the folder it's in there.
import type { Visibility } from "../../api";
import { DEFAULT_PROTECTED } from "../../components/Safety";
import { list, t } from "../../i18n";
import { folderName, samePath } from "../../lib/customCommands";
import { NO_VISIBILITY } from "../../lib/repoPrefs";
import { isObject, isStrings, same, type Change } from "./setting";

/** A repository's settings, with what they are until they're changed. */
export const REPOSITORY_SETTINGS: { name: string; words: string; fallback: unknown; read: (value: unknown) => unknown }[] = [
  { name: "pins", words: t("settingsImport.pinnedBranches"), fallback: [], read: (value) => (isStrings(value) ? value : undefined) },
  { name: "visibility", words: t("settingsImport.hiddenBranches"), fallback: NO_VISIBILITY, read: (value) => (isObject(value) ? visibility(value) : undefined) },
  { name: "protectedBranches", words: t("settingsImport.protectedBranches"), fallback: DEFAULT_PROTECTED, read: (value) => (isStrings(value) ? value : undefined) },
  { name: "issueTracker", words: t("settingsImport.issueTracker"), fallback: null, read: (value) => (value === null || value === "off" || (isObject(value) && typeof value.kind === "string") ? value : undefined) },
];

const visibility = ({ hidden, solo }: Record<string, unknown>): Visibility => ({ hidden: isStrings(hidden) ? hidden : [], solo: isStrings(solo) ? solo : [] });

/** A repository setting's key ("pins:/Users/maya/feast") as its name and folder. */
function repoKey(key: string): { name: string; path: string } | null {
  const at = key.indexOf(":");
  if (at <= 0) return null;
  const path = key.slice(at + 1);
  return /^([a-zA-Z]:)?[\\/]/.test(path) ? { name: key.slice(0, at), path } : null;
}

/** The repository settings in `file` that are different here: what to say of them, and what to keep. */
export function planRepositories(file: ReadonlyMap<string, unknown>, stored: (key: string) => unknown, repositories: string[]): { changes: Change[]; writes: Map<string, unknown> } {
  const writes = new Map<string, unknown>();
  /** What's different, by the folder of the repository it's for. */
  const here = new Map<string, string[]>();
  const elsewhere = new Set<string>();
  for (const { name, words, fallback, read } of REPOSITORY_SETTINGS) {
    for (const [key, value] of file) {
      const repo = repoKey(key);
      if (repo?.name !== name) continue;
      const next = read(value);
      if (next === undefined) continue;
      const target = repositories.find((path) => samePath(path, repo.path)) ?? repositories.find((path) => folderName(path) === folderName(repo.path));
      const place = `${name}:${target ?? repo.path}`;
      if (same(next, read(writes.get(place) ?? stored(place)) ?? fallback)) continue;
      writes.set(place, next);
      if (!target) elsewhere.add(folderName(repo.path));
      else here.set(target, [...new Set([...(here.get(target) ?? []), words])]);
    }
  }
  const sentence = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);
  const changes: Change[] = [...here].map(([path, what]) => ({ label: folderName(path), to: sentence(list(what)) }));
  if (elsewhere.size > 0) changes.push({ label: t("settingsImport.notOpenedHereYet"), to: list([...elsewhere].sort()) });
  return { changes, writes };
}
