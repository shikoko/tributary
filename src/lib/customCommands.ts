// Custom commands: people's own programs and scripts (a team's deploy script, say), files to
// open and web pages, set up in Settings and started from the command palette, the toolbar's
// Open menu, or a commit's or branch's menu. Tributary starts a program itself, in the
// repository's folder, with each argument as it is: never through a shell, so a branch's name
// can't do anything but be an argument.
import { t, list } from "../i18n";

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

export function newCommandId(): string {
  return `command-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A value in braces, "{branch}" or "{ask:Version}" (or one Tributary doesn't know, like "{repo_path}"), or a brace written twice. */
const BRACED = /\{\{|\}\}|\{([a-zA-Z][\w.-]*)(?::([^{}]*))?\}/g;

/** Each {…} in `text`: its name, or "ask" with its label. "{{" and "}}" are a brace. */
function* braced(text: string): Generator<{ at: number; length: number; name: string; label?: string }> {
  for (const match of text.matchAll(BRACED)) {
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
  return fillParts(text, values, missing)
    .map((part) => part.text)
    .join("");
}

/** A piece of `text` with its values filled in: as typed, a value filled in, or one that's missing (shown as `missing` gives it). */
export interface FilledPart {
  text: string;
  kind: "typed" | "value" | "missing";
}

/** `text` with its values filled in, in pieces, to show which parts are values. */
export function fillParts(text: string, values: CommandValues, missing: (name: string) => string = (name) => `{${name}}`): FilledPart[] {
  const parts: FilledPart[] = [];
  const add = (piece: string, kind: FilledPart["kind"]) => {
    if (piece === "" && kind === "typed") return;
    const last = parts[parts.length - 1];
    if (last && last.kind === "typed" && kind === "typed") last.text += piece;
    else parts.push({ text: piece, kind });
  };
  let from = 0;
  for (const match of text.matchAll(BRACED)) {
    add(text.slice(from, match.index), "typed");
    from = match.index + match[0].length;
    if (match[0] === "{{") add("{", "typed");
    else if (match[0] === "}}") add("}", "typed");
    else if (match[1] === "ask") {
      const label = askLabel(match[2]);
      if (label in values.asked) add(values.asked[label], "value");
      else add(missing(`ask:${label}`), "missing");
    } else if ((PLACEHOLDERS as readonly string[]).includes(match[1]) && match[2] === undefined) {
      const value = values[match[1] as Placeholder];
      if (value === null) add(missing(match[1]), "missing");
      else add(value, "value");
    } else add(match[0], "typed");
  }
  add(text.slice(from), "typed");
  return parts;
}

/** `text` in pieces: the values Tributary fills in ({folder}, {ask:Version}) apart from what's typed around them, to pick them out. */
export function valueParts(text: string): { text: string; value: boolean }[] {
  const parts: { text: string; value: boolean }[] = [];
  let from = 0;
  for (const found of braced(text)) {
    const known = found.name === "ask" || ((PLACEHOLDERS as readonly string[]).includes(found.name) && found.label === undefined);
    if (!known) continue;
    if (found.at > from) parts.push({ text: text.slice(from, found.at), value: false });
    parts.push({ text: text.slice(found.at, found.at + found.length), value: true });
    from = found.at + found.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), value: false });
  return parts;
}

/** Names people give the values Tributary fills in, from other tools and by guessing, all lower case without "_" or "-". */
const ALIASES: Record<Placeholder, readonly string[]> = {
  sha: ["commit", "commitid", "commitsha", "commithash", "hash", "rev", "revision", "oid", "id"],
  branch: ["branchname", "ref", "refname", "currentbranch", "headbranch", "headref"],
  remote: ["remoteurl", "remoteaddress", "url", "origin", "originurl", "upstream", "upstreamurl"],
  folder: [
    "repopath",
    "repodir",
    "repofolder",
    "repositorypath",
    "repositorydir",
    "repositoryfolder",
    "path",
    "dir",
    "directory",
    "cwd",
    "pwd",
    "workdir",
    "workingdir",
    "workingdirectory",
    "worktree",
    "root",
    "rootdir",
    "toplevel",
    "projectdir",
    "projectpath",
    "projectfolder",
    "folderpath",
  ],
  repository: ["repo", "reponame", "repositoryname", "name", "project", "projectname", "foldername"],
};

/** How many letters are different between `a` and `b` (added, left out or changed). */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The value someone most likely meant by a name Tributary doesn't know: {folder} for {repoPath}, {branch} for {brnach}. */
export function suggestPlaceholder(name: string): Placeholder | null {
  const plain = name.toLowerCase().replace(/[_.\s-]/g, "");
  for (const placeholder of PLACEHOLDERS) if (plain === placeholder || ALIASES[placeholder].includes(plain)) return placeholder;
  // A slip of the keyboard: a letter or two out.
  const close = PLACEHOLDERS.filter((placeholder) => distance(plain, placeholder) <= (placeholder.length > 4 ? 2 : 1));
  return close.length === 1 ? close[0] : null;
}

/** `text` with every {`from`} changed to {`to`}. */
export function renamePlaceholder(text: string, from: string, to: string): string {
  let out = "";
  let at = 0;
  for (const found of braced(text)) {
    if (found.name !== from || found.label !== undefined) continue;
    out += `${text.slice(at, found.at)}{${to}}`;
    at = found.at + found.length;
  }
  return out + text.slice(at);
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

/**
 * A command line in its pieces, the program first, as a terminal splits it: at spaces, with
 * quotes ("…" or '…') keeping spaces, or the other quote, in one piece. A backslash is only
 * a backslash, as in Windows' paths. A quote that isn't closed goes on to the end.
 */
export function splitLine(line: string): string[] {
  const pieces: string[] = [];
  let piece = "";
  let started = false;
  let quote: string | null = null;
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null;
      else piece += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) pieces.push(piece);
      piece = "";
      started = false;
    } else {
      piece += char;
      started = true;
    }
  }
  if (started) pieces.push(piece);
  return pieces;
}

/** Whether `line` has a quote that isn't closed. */
export function openQuote(line: string): boolean {
  let quote: string | null = null;
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
  }
  return quote !== null;
}

/** A piece as it's typed on a command line: as it is, or in quotes when it's empty or has a space or a quote in it. */
export function shown(piece: string): string {
  if (piece !== "" && !/[\s"']/.test(piece)) return piece;
  if (!piece.includes('"')) return `"${piece}"`;
  if (!piece.includes("'")) return `'${piece}'`;
  // Both quotes: each " on its own, in the other quotes.
  return piece
    .split('"')
    .map((part) => `"${part}"`)
    .join(`'"'`);
}

/** Pieces as one command line, as `splitLine` reads it back. */
export function joinLine(pieces: string[]): string {
  return pieces.map(shown).join(" ");
}

/** The command line, to show: the program and its arguments, quoted where they need it. */
export function commandLine(program: string, args: string[]): string {
  return joinLine([program, ...args]);
}

/** What a command runs or opens, as typed: its placeholders as they are. */
export function typedLine(command: Pick<CustomCommand, "kind" | "program" | "args">): string {
  return command.kind === "run" ? commandLine(command.program.trim(), command.args) : command.program.trim();
}

/** A command's program and arguments from the line they were typed as. */
export function fromLine(line: string): { program: string; args: string[] } {
  const [program = "", ...args] = splitLine(line);
  return { program, args };
}

/** What a command will run or open with `values`, to show it: values asked for and not typed yet are shown as <Label>. */
export function previewLine(command: Pick<CustomCommand, "kind" | "program" | "args">, values: CommandValues): string {
  const missing = (name: string) => (name.startsWith("ask:") ? `<${name.slice(4)}>` : `{${name}}`);
  if (command.kind !== "run") return fill(command.program.trim(), values, missing);
  return commandLine(fill(command.program.trim(), values, missing), command.args.map((arg) => fill(arg, values, missing)));
}

/** A program's file name and the folder it's in ("" for one found by its name alone, "." for one at the top of the repository). */
export function programParts(program: string): { name: string; folder: string } {
  const path = program.trim();
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (cut < 0) return { name: path, folder: "" };
  const folder = path.slice(0, cut);
  return { name: path.slice(cut + 1), folder: folder === "" ? path.slice(0, 1) : folder };
}

/** Where a program is, by how it's written: a whole path, in the home folder, in the repository, or found by its name. */
export function programPlace(program: string): "path" | "repository" | "search" {
  const path = program.trim();
  if (/^([a-zA-Z]:[\\/]|[\\/]|~[\\/]|\{folder\})/.test(path)) return "path";
  return /[\\/]/.test(path) ? "repository" : "search";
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

/** Whether a command is offered in `place`, in the repository at `folder`. */
export function offeredIn(command: CustomCommand, place: CommandPlace, folder: string): boolean {
  return command.places.includes(place) && (command.repositories.length === 0 || command.repositories.some((path) => samePath(path, folder)));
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

/**
 * What a command runs, to know a command that hasn't run here before: its program and
 * arguments as typed, or the file or page it opens.
 */
export function fingerprint(command: Pick<CustomCommand, "kind" | "program" | "args">): string {
  return command.kind === "run" ? JSON.stringify([command.program.trim(), ...command.args]) : JSON.stringify([command.kind, command.program.trim()]);
}

/**
 * How a program runs: its output shown in the Activity panel until it's done, in the
 * background with a message when it's done, or as an app that stays open, shown as open (with
 * its output) until it's closed.
 */
export type RunMode = "output" | "background" | "app";

export const RUN_MODES: readonly RunMode[] = ["output", "background", "app"];

/**
 * How `command` runs, given whether its program opens a window of its own (`opensAWindow`):
 * as it's set, or when it isn't, as an app if it does.
 */
export function runMode(command: Pick<CustomCommand, "quiet" | "app">, opensAWindow: boolean): RunMode {
  if (command.app === true) return "app";
  if (command.quiet) return "background";
  return command.app === undefined && opensAWindow ? "app" : "output";
}

/** Whether `command` runs as an app only because its program opens a window of its own. */
export function pickedForYou(command: Pick<CustomCommand, "quiet" | "app">, opensAWindow: boolean): boolean {
  return command.app === undefined && !command.quiet && opensAWindow;
}

/**
 * What to change for `command` to run as `mode`: left to its program when that gives the same,
 * so a program that opens a window still runs as an app if it's changed to one that does.
 */
export function withRunMode(mode: RunMode, opensAWindow: boolean): Pick<CustomCommand, "quiet" | "app"> {
  const app = mode === "app";
  return { quiet: mode === "background", app: app === opensAWindow ? undefined : app };
}

/** A place in a hint, like "the commit menu". */
function placeName(place: CommandPlace): string {
  if (place === "commit") return t("customCommands.theCommitMenu");
  if (place === "branch") return t("customCommands.theBranchMenu");
  if (place === "open") return t("customCommands.theOpenMenu");
  return t("customCommands.theCommandPalette");
}

/**
 * A command's hint in Settings: where it's offered, and how it runs (`opensAWindow`: whether
 * its program opens a window of its own, when that's known).
 */
export function describeCommand(command: CustomCommand, opensAWindow = false): string {
  const places = PLACES.filter((place) => command.places.includes(place)).map(placeName);
  const parts = [places.length > 0 ? t("customCommands.inPlaces", { places: list(places) }) : t("customCommands.notInAnyMenu")];
  if (command.direct && inAMenu(command)) parts.push(t("customCommands.inTheMenuItself"));
  if (command.repositories.length > 0) parts.push(t("customCommands.onlyInRepository", { repository: list(command.repositories.map(folderName)) }));
  const { asks } = placeholdersOf(command);
  if (asks.length > 0) parts.push(t("customCommands.asksForLabelsFirst", { labels: list(asks.map((label) => `“${label}”`)) }));
  const mode = runMode(command, opensAWindow);
  if (command.kind === "run" && mode === "background") parts.push(t("customCommands.runsInTheBackground"));
  if (command.kind === "run" && mode === "app") parts.push(t("customCommands.staysOpenLikeAnApp"));
  if (!command.confirm && asks.length === 0) parts.push(command.kind === "run" ? t("customCommands.runsWithoutAsking") : t("customCommands.opensWithoutAsking"));
  return parts.join(" ");
}

/** How a command is set to run, in a few words each: "Only in studio", "Shows its output", "Asks before it runs". */
export function optionWords(command: CustomCommand, opensAWindow = false): string[] {
  const words = [
    command.repositories.length > 0 ? t("customCommands.onlyInName", { repository: list(command.repositories.map(folderName)) }) : t("customCommands.inEveryRepository"),
  ];
  if (command.kind === "run") words.push(RUN_MODE_WORDS[runMode(command, opensAWindow)]());
  if (command.kind === "run") words.push(command.confirm ? t("customCommands.asksBeforeItRuns") : t("customCommands.runsWithoutAskingShort"));
  else words.push(command.confirm ? t("customCommands.asksBeforeItOpens") : t("customCommands.opensWithoutAskingShort"));
  return words;
}

const RUN_MODE_WORDS: Record<RunMode, () => string> = {
  output: () => t("customCommands.showsItsOutput"),
  background: () => t("customCommands.runsInTheBackgroundShort"),
  app: () => t("customCommands.anAppThatStaysOpen"),
};

/** A name for a command that opens a file or a web page: "Open Feast.uproject", "Open ci.example.com". */
export function suggestedName(command: Pick<CustomCommand, "kind" | "program">): string {
  const what = command.program.trim();
  if (!what || command.kind === "run") return "";
  if (command.kind === "web") {
    const host = /^https?:\/\/([^/?#\s{}]+)/i.exec(what)?.[1];
    return host ? t("customCommands.openName", { name: host.replace(/^www\./i, "") }) : "";
  }
  const name = folderName(what);
  return name && !/[{}]/.test(name) ? t("customCommands.openName", { name }) : "";
}

/** Whether it's in the commit or branch menu, where it can be in the menu itself. */
export function inAMenu(command: Pick<CustomCommand, "places">): boolean {
  return command.places.includes("commit") || command.places.includes("branch");
}

/** The parts of a command, in the order they're set up: what it does, what it runs, where it's started, and its name. */
export type CommandStep = "kind" | "what" | "places" | "name";

export const STEPS: readonly CommandStep[] = ["kind", "what", "places", "name"];

/** Why a command's `step` isn't ready, or null. */
export function stepProblem(command: CustomCommand, step: CommandStep, others: CustomCommand[]): string | null {
  if (step === "what") {
    const what = command.program.trim();
    if (command.kind === "file") return what ? null : t("customCommands.chooseTheFileItOpens");
    if (command.kind === "web") {
      if (!what) return t("customCommands.typeTheAddressOfThePage");
      return /^(https?:\/\/|\{)/i.test(what) ? null : t("customCommands.theAddressStartsWithHttps");
    }
    return what ? null : t("customCommandDialog.chooseTheProgramItRuns");
  }
  if (step === "places") return command.places.length > 0 ? null : t("customCommands.pickAtLeastOnePlace");
  if (step === "name") {
    const name = command.name.trim();
    if (!name) return t("customCommandDialog.giveItAName");
    if (others.some((other) => other.id !== command.id && other.name.trim().toLowerCase() === name.toLowerCase())) {
      return t("customCommandDialog.anotherCommandIsCalledName", { name: `“${name}”` });
    }
  }
  return null;
}

/** Why a command can't be saved, or null: the first of its steps that isn't ready. */
export function commandProblem(command: CustomCommand, others: CustomCommand[]): string | null {
  for (const step of STEPS) {
    const problem = stepProblem(command, step, others);
    if (problem) return problem;
  }
  return null;
}

/** The step a problem from `commandProblem` is in, to go back to it. */
export function problemStep(command: CustomCommand, others: CustomCommand[]): CommandStep | null {
  return STEPS.find((step) => stepProblem(command, step, others) !== null) ?? null;
}

/** Commands read from settings (perhaps imported, or from an older version): anything malformed is left out. */
export function readCommands(value: unknown): CustomCommand[] {
  if (!Array.isArray(value)) return [];
  const places = new Set<CommandPlace>(PLACES);
  const kinds = new Set<CommandKind>(KINDS);
  return value.flatMap((item): CustomCommand[] => {
    if (!item || typeof item !== "object") return [];
    const { id, name, kind, program, args, repositories, repository } = item as Record<string, unknown>;
    if (typeof id !== "string" || typeof name !== "string" || typeof program !== "string") return [];
    if (!Array.isArray(args) || !args.every((arg) => typeof arg === "string")) return [];
    // One from a newer version that does something this one doesn't know: left out, rather than run as a program.
    if (kind !== undefined && !kinds.has(kind as CommandKind)) return [];
    const where = Array.isArray((item as { places?: unknown }).places) ? ((item as { places: unknown[] }).places.filter((place) => places.has(place as CommandPlace)) as CommandPlace[]) : [];
    return [
      {
        id,
        name,
        // Saved before there was a choice: it runs a program.
        kind: (kind as CommandKind | undefined) ?? "run",
        program,
        args: kind === "file" || kind === "web" ? [] : (args as string[]),
        places: where,
        // Kept to one repository before there could be several: that one.
        repositories: Array.isArray(repositories)
          ? repositories.filter((path): path is string => typeof path === "string" && path !== "")
          : typeof repository === "string" && repository !== ""
            ? [repository]
            : [],
        quiet: (item as { quiet?: unknown }).quiet === true,
        // Not set: as its program is.
        ...(typeof (item as { app?: unknown }).app === "boolean" ? { app: (item as { app: boolean }).app } : {}),
        // Asking is the safe side: only a command set not to ask doesn't.
        confirm: (item as { confirm?: unknown }).confirm !== false,
        direct: (item as { direct?: unknown }).direct === true,
      },
    ];
  });
}

/**
 * Commands from settings saved on another computer, for this one: each repository a command
 * is kept to goes to the repository with the same folder name here (among `repositories`),
 * when its folder isn't here.
 */
export function moveCommands(commands: CustomCommand[], repositories: string[]): CustomCommand[] {
  return commands.map((command) => {
    const moved = command.repositories.map((kept) => {
      if (repositories.some((path) => samePath(path, kept))) return kept;
      return repositories.find((path) => folderName(path) === folderName(kept)) ?? kept;
    });
    return moved.every((path, index) => path === command.repositories[index]) ? command : { ...command, repositories: moved };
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

/**
 * The repository a command's page in Settings shows it on, and tries it in: the open one when
 * the command is offered there (in every repository, or in that one among others), or else the
 * first one it's kept to; null with neither.
 */
export function shownRepository(command: Pick<CustomCommand, "repositories">, open: string | null): string | null {
  if (command.repositories.length === 0) return open;
  if (open !== null && command.repositories.some((path) => samePath(path, open))) return open;
  return command.repositories[0];
}

/**
 * A repository that may not be open, as read from its folder: its checked-out commit and
 * branch, and the branch it pulls from (`summary`, null when it couldn't be read), and its
 * remotes' names.
 */
export function repositoryFrom(
  path: string,
  summary: { head: string | null; branch: string | null; upstream: string | null } | null,
  remotes: { name: string }[],
): CommandRepository {
  return {
    path,
    headCommit: summary?.head ?? null,
    headBranch: summary?.branch ?? null,
    upstream: summary?.upstream ?? null,
    remotes: remotes.map((remote) => remote.name),
  };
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
