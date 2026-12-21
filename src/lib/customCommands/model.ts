// What a custom command is: its kinds, the places it's offered, the values it can fill in, and a new one.

/** What a command does: run a program, open a file with its app, or open a web page. */
export type CommandKind = "run" | "file" | "web";

export const KINDS: readonly CommandKind[] = ["file", "web", "run"];

/** Where a command can be offered: the command palette, the toolbar's Open menu, a commit's menu, a branch's menu. */
export type CommandPlace = "commit" | "branch" | "palette" | "open";

/** Every place, in the order they're offered when setting one up. */
export const PLACES: readonly CommandPlace[] = ["palette", "open", "commit", "branch"];

/** What Settings keeps for one custom command. */
export interface CustomCommand {
  /** Stays the same when it's renamed. */
  id: string;
  /** What it's called in the menus, like "Deploy to staging". */
  name: string;
  /** What it does (commands saved before there was a choice run a program). */
  kind: CommandKind;
  /**
   * The program or script, like "./tools/deploy.sh" (a relative one is in the repository);
   * for a file, the file (like "{folder}/Feast.uproject"); for a web page, its address.
   */
  program: string;
  /** Its arguments, each one passed as it is, with values like {branch} filled in (none for a file or a web page). */
  args: string[];
  /** Where it's offered. */
  places: CommandPlace[];
  /** The repositories (their folders) it's offered in; none for every repository. */
  repositories: string[];
  /** Runs without showing the Activity panel: a message says when it's done. */
  quiet: boolean;
  /**
   * It's an app that stays open (an editor, say): shown as open while it is, not as running.
   * Left out, it's one when its program opens a window of its own (see `runMode`).
   */
  app?: boolean;
  /** Shows what it will run, and asks, before running it. */
  confirm: boolean;
  /** In the commit and branch menus, it's an item of the menu itself, not under "Custom commands". */
  direct: boolean;
}

/** Where the commands are kept (with Tributary's other settings, so they're exported too). */
export const CUSTOM_COMMANDS = "customCommands";

/**
 * The commands that have been made, changed or run on this computer, by what they run (see
 * `fingerprint`). It isn't exported, so a command that comes with imported settings asks
 * before its first run here.
 */
export const TRUSTED_COMMANDS = "customCommands.trusted";

/** The values Tributary fills in, by their name in braces. */
export const PLACEHOLDERS = ["sha", "branch", "remote", "folder", "repository"] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

/** What a run fills in: from what was right-clicked, the repository, and what was typed. */
export interface CommandValues {
  /** The commit's full SHA: the one right-clicked, or the branch's latest. */
  sha: string | null;
  /** The branch's name: the one right-clicked, or the checked-out one. */
  branch: string | null;
  /** The address of the branch's remote, or of origin. */
  remote: string | null;
  /** The repository's folder. */
  folder: string;
  /** The repository's folder's name. */
  repository: string;
  /** What was typed for each {ask:…}, by its label. */
  asked: Record<string, string>;
}

/** A new command, still to be filled in. */
export function blankCommand(repositories: string[] = [], kind: CommandKind = "run"): CustomCommand {
  return { id: newCommandId(), name: "", kind, program: "", args: [], places: ["palette"], repositories, quiet: false, confirm: true, direct: false };
}

function newCommandId(): string {
  return `command-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Folders written either way (separators, a trailing one, case on Windows) are the same. */
export function samePath(a: string, b: string): boolean {
  const normalize = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "");
  const [x, y] = [normalize(a), normalize(b)];
  return /^[a-zA-Z]:\//.test(x) ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/** A folder's name: "notebook" for "/Users/maya/notebook". */
export function folderName(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? path;
}

/**
 * What a command runs, to know a command that hasn't run here before: its program and
 * arguments as typed, or the file or page it opens.
 */
export function fingerprint(command: Pick<CustomCommand, "kind" | "program" | "args">): string {
  return command.kind === "run" ? JSON.stringify([command.program.trim(), ...command.args]) : JSON.stringify([command.kind, command.program.trim()]);
}
