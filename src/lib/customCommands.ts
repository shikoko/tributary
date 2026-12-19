// Custom commands: people's own programs and scripts (a team's deploy script, say), set up in
// Settings and run from the commit and branch menus or the command palette. Tributary starts
// the program itself, in the repository's folder, with each argument as it is: never through
// a shell, so a branch's name can't do anything but be an argument.
import { t, list } from "../i18n";

/** Where a command can be offered. */
export type CommandPlace = "commit" | "branch" | "palette";

/** What Settings keeps for one custom command. */
export interface CustomCommand {
  /** Stays the same when it's renamed. */
  id: string;
  /** What it's called in the menus, like "Deploy to staging". */
  name: string;
  /** The program or script, like "./tools/deploy.sh" (a relative one is in the repository). */
  program: string;
  /** Its arguments, each one passed as it is, with values like {branch} filled in. */
  args: string[];
  /** Where it's offered. */
  places: CommandPlace[];
  /** The repository (its folder) it's offered in, or null for every repository. */
  repository: string | null;
  /** Runs without showing the Activity panel: a message says when it's done. */
  quiet: boolean;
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
export function blankCommand(repository: string | null): CustomCommand {
  return { id: newCommandId(), name: "", program: "", args: [], places: ["commit", "branch"], repository, quiet: false, confirm: true, direct: false };
}

export function newCommandId(): string {
  return `command-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Each {…} in `text`: its name, or "ask" with its label. "{{" and "}}" are a brace. */
function* braced(text: string): Generator<{ at: number; length: number; name: string; label?: string }> {
  const pattern = /\{\{|\}\}|\{([a-zA-Z]+)(?::([^{}]*))?\}/g;
  for (const match of text.matchAll(pattern)) {
    if (match[0] === "{{" || match[0] === "}}") continue;
    yield { at: match.index, length: match[0].length, name: match[1], label: match[2] };
  }
}

/** A value asked for: {ask:Version} → "Version"; {ask} → "Value". */
const askLabel = (label: string | undefined) => label?.trim() || t("customCommandDialog.value");

/** What a command's program and arguments use: the values it needs, what it asks for, and what Tributary doesn't know. */
export function placeholdersOf(command: Pick<CustomCommand, "program" | "args">): { uses: Set<Placeholder>; asks: string[]; unknown: string[] } {
  const uses = new Set<Placeholder>();
  const asks: string[] = [];
  const unknown: string[] = [];
  for (const text of [command.program, ...command.args]) {
    for (const { name, label } of braced(text)) {
      if (name === "ask") {
        const asked = askLabel(label);
        if (!asks.includes(asked)) asks.push(asked);
      } else if ((PLACEHOLDERS as readonly string[]).includes(name) && label === undefined) {
        uses.add(name as Placeholder);
      } else {
        const typed = label === undefined ? `{${name}}` : `{${name}:${label}}`;
        if (!unknown.includes(typed)) unknown.push(typed);
      }
    }
  }
  return { uses, asks, unknown };
}

/** `text` with its values filled in; what's missing (or asked for but not typed yet) is shown as `missing` gives it. */
export function fill(text: string, values: CommandValues, missing: (name: string) => string = (name) => `{${name}}`): string {
  let out = "";
  let from = 0;
  const pattern = /\{\{|\}\}|\{([a-zA-Z]+)(?::([^{}]*))?\}/g;
  for (const match of text.matchAll(pattern)) {
    out += text.slice(from, match.index);
    from = match.index + match[0].length;
    if (match[0] === "{{") out += "{";
    else if (match[0] === "}}") out += "}";
    else if (match[1] === "ask") {
      const label = askLabel(match[2]);
      out += label in values.asked ? values.asked[label] : missing(`ask:${label}`);
    } else if ((PLACEHOLDERS as readonly string[]).includes(match[1]) && match[2] === undefined) {
      const value = values[match[1] as Placeholder];
      out += value ?? missing(match[1]);
    } else out += match[0];
  }
  return out + text.slice(from);
}

/** Why a command can't run with `values`: a value it needs that isn't there. */
export function missingValue(command: Pick<CustomCommand, "program" | "args">, values: Pick<CommandValues, "sha" | "branch" | "remote">): string | null {
  const { uses } = placeholdersOf(command);
  if (uses.has("branch") && !values.branch) return t("customCommands.needsABranchCheckedOut");
  if (uses.has("remote") && !values.remote) return t("customCommands.needsARemote");
  if (uses.has("sha") && !values.sha) return t("customCommands.needsACommit");
  return null;
}

/** The program and arguments to run, every value filled in. */
export function prepare(command: Pick<CustomCommand, "program" | "args">, values: CommandValues): { program: string; args: string[] } {
  return { program: fill(command.program.trim(), values, () => ""), args: command.args.map((arg) => fill(arg, values, () => "")) };
}

/** An argument as it would be typed in a terminal, to show it. */
export function shown(arg: string): string {
  if (arg === "") return "''";
  return /^[\w@%+=:,./\\~-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** The command line, to show: the program and its quoted arguments. */
export function commandLine(program: string, args: string[]): string {
  return [shown(program), ...args.map(shown)].join(" ");
}

/** What a command runs, as typed: its placeholders as they are. */
export function typedLine(command: Pick<CustomCommand, "program" | "args">): string {
  return [command.program.trim(), ...command.args.map((arg) => (/\s/.test(arg) || arg === "" ? shown(arg) : arg))].join(" ");
}

/** What a command will run with `values`, to show it: values asked for and not typed yet are shown as <Label>. */
export function previewLine(command: Pick<CustomCommand, "program" | "args">, values: CommandValues): string {
  const missing = (name: string) => (name.startsWith("ask:") ? `<${name.slice(4)}>` : `{${name}}`);
  return commandLine(fill(command.program.trim(), values, missing), command.args.map((arg) => fill(arg, values, missing)));
}

/**
 * A command line cut to about `max` characters for a menu, with "…" in the middle: the program
 * at the start, and more of the end, where the values filled in and the options usually are.
 * Each side is cut where an argument, or a folder in a path, starts or ends.
 */
export function shortLine(line: string, max = 64): string {
  if (line.length <= max) return line;
  const room = max - 3;
  // The start: two fifths at most, up to the last space in it (the program at least).
  let head = line.slice(0, Math.floor(room * 0.4));
  const space = head.lastIndexOf(" ");
  if (space > 0) head = head.slice(0, space);
  // The end: the rest, from the first space or "/" or "\\" in its first third.
  let tail = line.slice(line.length - (room - head.length));
  const cut = tail.search(/[ /\\]/);
  if (cut >= 0 && cut < tail.length / 3) tail = tail.slice(cut + 1);
  return `${head.trimEnd()} … ${tail.trimStart()}`;
}

/** Arguments from the box that has one on each line: blank lines are left out, the rest kept as typed. */
export function argsFromLines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => line.trim() !== "");
}

/** Whether a command is offered in `place`, in the repository at `folder`. */
export function offeredIn(command: CustomCommand, place: CommandPlace, folder: string): boolean {
  return command.places.includes(place) && (command.repository === null || samePath(command.repository, folder));
}

/** The commands offered in `place` in the repository at `folder`, in the order they were made. */
export function commandsFor(commands: CustomCommand[], place: CommandPlace, folder: string): CustomCommand[] {
  return commands.filter((command) => offeredIn(command, place, folder));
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

/** What a command runs, to know a command that hasn't run here before: its program and arguments, as typed. */
export function fingerprint(command: Pick<CustomCommand, "program" | "args">): string {
  return JSON.stringify([command.program.trim(), ...command.args]);
}

/** A command's hint in Settings: where it's offered, and how it runs. */
export function describeCommand(command: CustomCommand): string {
  const places = command.places.map((place) =>
    place === "commit" ? t("customCommands.theCommitMenu") : place === "branch" ? t("customCommands.theBranchMenu") : t("customCommands.theCommandPalette"),
  );
  const parts = [places.length > 0 ? t("customCommands.inPlaces", { places: list(places) }) : t("customCommands.notInAnyMenu")];
  if (command.direct && inAMenu(command)) parts.push(t("customCommands.inTheMenuItself"));
  if (command.repository) parts.push(t("customCommands.onlyInRepository", { repository: folderName(command.repository) }));
  const { asks } = placeholdersOf(command);
  if (asks.length > 0) parts.push(t("customCommands.asksForLabelsFirst", { labels: list(asks.map((label) => `“${label}”`)) }));
  if (command.quiet) parts.push(t("customCommands.runsQuietly"));
  if (!command.confirm && asks.length === 0) parts.push(t("customCommands.runsWithoutAsking"));
  return parts.join(" ");
}

/** Whether it's in the commit or branch menu, where it can be in the menu itself. */
export function inAMenu(command: Pick<CustomCommand, "places">): boolean {
  return command.places.includes("commit") || command.places.includes("branch");
}

/** Why a command can't be saved, or null. */
export function commandProblem(command: CustomCommand, others: CustomCommand[]): string | null {
  const name = command.name.trim();
  if (!name) return t("customCommandDialog.giveItAName");
  if (others.some((other) => other.id !== command.id && other.name.trim().toLowerCase() === name.toLowerCase())) {
    return t("customCommandDialog.anotherCommandIsCalledName", { name: `“${name}”` });
  }
  if (!command.program.trim()) return t("customCommandDialog.chooseTheProgramItRuns");
  return null;
}

/** Commands read from settings (perhaps imported, or from an older version): anything malformed is left out. */
export function readCommands(value: unknown): CustomCommand[] {
  if (!Array.isArray(value)) return [];
  const places = new Set<CommandPlace>(["commit", "branch", "palette"]);
  return value.flatMap((item): CustomCommand[] => {
    if (!item || typeof item !== "object") return [];
    const { id, name, program, args, repository } = item as Record<string, unknown>;
    if (typeof id !== "string" || typeof name !== "string" || typeof program !== "string") return [];
    if (!Array.isArray(args) || !args.every((arg) => typeof arg === "string")) return [];
    const where = Array.isArray((item as { places?: unknown }).places) ? ((item as { places: unknown[] }).places.filter((place) => places.has(place as CommandPlace)) as CommandPlace[]) : [];
    return [
      {
        id,
        name,
        program,
        args: args as string[],
        places: where,
        repository: typeof repository === "string" ? repository : null,
        quiet: (item as { quiet?: unknown }).quiet === true,
        // Asking is the safe side: only a command set not to ask doesn't.
        confirm: (item as { confirm?: unknown }).confirm !== false,
        direct: (item as { direct?: unknown }).direct === true,
      },
    ];
  });
}

/**
 * Commands from settings saved on another computer, for this one: a command kept to one
 * repository goes to the repository with the same folder name here (among `repositories`),
 * when its folder isn't here.
 */
export function moveCommands(commands: CustomCommand[], repositories: string[]): CustomCommand[] {
  return commands.map((command) => {
    if (!command.repository || repositories.some((path) => samePath(path, command.repository!))) return command;
    const here = repositories.find((path) => folderName(path) === folderName(command.repository!));
    return here ? { ...command, repository: here } : command;
  });
}

/** What a command was picked on: a commit, a branch's label, or nothing (the command palette: the checked-out commit and branch). */
export type CommandTarget =
  | { kind: "commit"; sha: string }
  /** `remote`: the remote the branch goes with, if it has one. */
  | { kind: "branch"; branch: string; sha: string; remote: string | null }
  | { kind: "head" };

/** What the values come from in the open repository. */
export interface CommandRepository {
  path: string;
  headCommit: string | null;
  headBranch: string | null;
  /** The remote the checked-out branch pulls from, like "origin/main". */
  upstream: string | null;
  remotes: string[];
}

/** The remote a run uses: the branch's own, the checked-out branch's, origin, or the first. */
export function remoteFor(repository: CommandRepository, target: CommandTarget): string | null {
  const own = target.kind === "branch" ? target.remote : repository.upstream ? remoteOf(repository.upstream, repository.remotes) : null;
  if (own && repository.remotes.includes(own)) return own;
  return repository.remotes.includes("origin") ? "origin" : (repository.remotes[0] ?? null);
}

/** "origin" for "origin/feature/x", knowing the remotes' names (one may have a slash in it). */
function remoteOf(name: string, remotes: string[]): string | null {
  return remotes.filter((remote) => name.startsWith(`${remote}/`)).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** What a run from `target` fills in; `addresses`: each remote's address, by name, as far as they're known. */
export function valuesFor(repository: CommandRepository, target: CommandTarget, addresses: Record<string, string>, asked: Record<string, string> = {}): CommandValues {
  const remote = remoteFor(repository, target);
  return {
    sha: target.kind === "head" ? repository.headCommit : target.sha,
    branch: target.kind === "branch" ? target.branch : repository.headBranch,
    // Its address, or (until that's known) its name.
    remote: remote === null ? null : (addresses[remote] ?? remote),
    folder: repository.path,
    repository: folderName(repository.path),
    asked,
  };
}
