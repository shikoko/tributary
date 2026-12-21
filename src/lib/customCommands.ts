// Custom commands: people's own programs and scripts (a team's deploy script, say), files to
// open and web pages, set up in Settings and started from the command palette, the toolbar's
// Open menu, or a commit's or branch's menu. Tributary starts a program itself, in the
// repository's folder, with each argument as it is: never through a shell, so a branch's name
// can't do anything but be an argument.
//
// This file reads and moves saved commands, and says which are offered where; the rest is in
// customCommands/, and every part of it can be imported from here.
import { type CommandKind, type CommandPlace, type CustomCommand, KINDS, PLACES, folderName, samePath } from "./customCommands/model";

export { blankCommand, type CommandKind, type CommandPlace, type CommandValues, CUSTOM_COMMANDS, type CustomCommand, fingerprint, folderName, type Placeholder, PLACES, samePath, TRUSTED_COMMANDS } from "./customCommands/model";
export { fill, type FilledPart, fillParts, missingValue, placeholdersOf, prepare, renamePlaceholder, suggestPlaceholder, valueParts } from "./customCommands/placeholders";
export { commandLine, fromLine, joinLine, openQuote, previewLine, programParts, programPlace, shortLine, shown, splitLine, typedLine } from "./customCommands/lines";
export { commandProblem, type CommandStep, describeCommand, inAMenu, optionWords, pickedForYou, problemStep, RUN_MODES, type RunMode, runMode, stepProblem, STEPS, suggestedName, withRunMode } from "./customCommands/describe";
export { type CommandRepository, type CommandTarget, remoteFor, repositoryFrom, shownRepository, valuesFor } from "./customCommands/repositories";

/** Whether a command is offered in `place`, in the repository at `folder`. */
export function offeredIn(command: CustomCommand, place: CommandPlace, folder: string): boolean {
  return command.places.includes(place) && (command.repositories.length === 0 || command.repositories.some((path) => samePath(path, folder)));
}

/** The commands offered in `place` in the repository at `folder`, in the order they were made. */
export function commandsFor(commands: CustomCommand[], place: CommandPlace, folder: string): CustomCommand[] {
  return commands.filter((command) => offeredIn(command, place, folder));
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
