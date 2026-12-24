// Moving Tributary's settings to another computer: everything kept in local storage,
// except what only makes sense here (open tabs, places in lists, what you last saw of each
// repository, folders, commit messages being written, what the Activity panel shows, notices
// dismissed, the accounts signed in to here). Repository settings (pins, protected and hidden
// branches, the issue tracker) go along, and so do custom commands; which commands have run
// here (and so run without a warning) doesn't. What importing them changes is worked out in
// app/settingsImport.
import { t } from "../i18n";

export const PREFIX = "tributary.";
/** Kept here only: never exported, and never taken from a file that has it. */
const LOCAL_ONLY = [
  /^tabs\./,
  /^place\./,
  /^seen\./,
  /^speed\.offered$/,
  /^clone\.parent$/,
  /^recentRepositories$/,
  /^commitDrafts$/,
  /^history$/,
  // A notice's own, or a repository's ("lfsNoticeDismissed:/Users/maya/feast").
  /Dismissed(:|$)/,
  /^accounts\.signedIn$/,
  /^identities\.used$/,
  /^customCommands\.trusted$/,
  // What ran last here, and what's been shown here.
  /^schedule\.(last|run)$/,
  /^forks\.run$/,
  /^whatsNew\.seen$/,
  /^tours\.first$/,
  /^settingsImport\./,
];

/** Whether the setting `name` (without "tributary.") only makes sense on the computer it's on. */
export const staysHere = (name: string) => LOCAL_ONLY.some((pattern) => pattern.test(name));

export interface SettingsFile {
  app: "Tributary";
  version: 1;
  /** When they were saved (ISO 8601). */
  exported: string;
  /** Each setting's key (without "tributary.") and its stored text (JSON). */
  settings: Record<string, string>;
}

/** The settings in `storage`, to save as a file. */
export function collectSettings(storage: Storage, now = new Date()): SettingsFile {
  const settings: Record<string, string> = {};
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(PREFIX)) continue;
    const name = key.slice(PREFIX.length);
    if (staysHere(name)) continue;
    const value = storage.getItem(key);
    if (value !== null) settings[name] = value;
  }
  return { app: "Tributary", version: 1, exported: now.toISOString(), settings };
}

/** The text of a file of settings, read back. */
export function readSettingsText(text: string): SettingsFile {
  let file: Partial<SettingsFile> | null = null;
  try {
    file = JSON.parse(text) as Partial<SettingsFile> | null;
  } catch {
    // Not JSON, so not one of Tributary's.
  }
  if (!file || file.app !== "Tributary" || file.version !== 1 || typeof file.settings !== "object" || !file.settings) {
    throw new Error(t("settingsTransfer.thatIsntAFileOfTributarys"));
  }
  return { app: "Tributary", version: 1, exported: typeof file.exported === "string" ? file.exported : "", settings: file.settings };
}
