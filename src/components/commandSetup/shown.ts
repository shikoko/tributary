// What a custom command's setup shows its values on (the open repository, or one chosen), and what it saves.
import { useEffect, useState } from "react";
import { customProgramIsApp } from "../../api/customCommands";
import { fill, folderName, repositoryFrom, samePath, shownRepository, valuesFor, type CommandRepository, type CommandValues, type CustomCommand } from "../../lib/customCommands";
import type { CommandSetupProps } from "../CommandSetup";
import { whileCurrent } from "../../lib/whileCurrent";

/** The repository a command's page tries it in, and what it fills in there, when that's shown. */
export interface Shown {
  /** Where "Try it" runs it: see `shownRepository`. */
  repository: CommandRepository | null;
  /**
   * The values it fills in there as it is (its checked-out branch), when it's kept to that one
   * repository; none (the values left as they're typed) when it's for every repository, or several.
   */
  sample: CommandValues | null;
  /** Its values all the same, to see whether a program can run there. */
  values: CommandValues | null;
  /** Its name, when the values are its own and it isn't the open one. */
  named: string | null;
}

/**
 * The repository `command`'s page tries it in (see `shownRepository`), and fills in its values
 * from when the command is kept to it alone: the open one as it is, with its remotes' addresses
 * read again; or another, read from its folder (its folder at once, the rest once it's read).
 */
export function useShown({ repository: open, addresses: openAddresses, readAddresses, readRepository }: CommandSetupProps, command: CustomCommand): Shown {
  const path = shownRepository(command, open?.path ?? null);
  const isOpen = path !== null && open !== null && samePath(path, open.path);
  const [read, setRead] = useState<{ path: string; repository: CommandRepository | null; addresses: Record<string, string> } | null>(null);
  useEffect(() => {
    if (path === null) return;
    let current = true;
    const done = (repository: CommandRepository | null, addresses: Record<string, string>) => {
      if (current) setRead({ path, repository, addresses });
    };
    if (isOpen) {
      if (readAddresses) void readAddresses(path).then((addresses) => done(null, addresses), () => {});
    } else if (readRepository) {
      void readRepository(path).then(({ repository, addresses }) => done(repository, addresses), () => {});
    }
    return () => {
      current = false;
    };
  }, [path, isOpen, readAddresses, readRepository]);
  if (path === null) return { repository: null, sample: null, values: null, named: null };
  const fresh = read && samePath(read.path, path) ? read : null;
  const repository = isOpen ? open : (fresh?.repository ?? repositoryFrom(path, null, []));
  const addresses = fresh?.addresses ?? (isOpen ? openAddresses : {});
  const own = command.repositories.length === 1;
  const values = valuesFor(repository, { kind: "head" }, addresses);
  return {
    repository,
    sample: own ? values : null,
    values,
    named: own && !isOpen ? folderName(repository.path) : null,
  };
}

/**
 * Whether `command`'s program opens a window of its own (an app, like an editor), as it would
 * run in the repository its page tries it in: false until that's known, and when it can't be
 * told.
 */
export function useOpensAWindow(command: CustomCommand, shown: Shown): boolean {
  const program = command.kind === "run" ? programToCheck(command.program, shown.values) : null;
  const path = shown.repository?.path ?? "";
  const [found, setFound] = useState<{ program: string; path: string; app: boolean } | null>(null);
  useEffect(() => {
    if (!program) return;
    return whileCurrent(customProgramIsApp(path, program), (app) => setFound({ program, path, app }), () => {});
  }, [program, path]);
  return found !== null && found.program === program && found.path === path && found.app;
}

/** The repository's name, to say where a try runs when the page doesn't show it: its values left unfilled, or another one's. */
export function triedIn({ repository, sample, named }: Shown): string | null {
  if (!repository) return null;
  return named ?? (sample ? null : folderName(repository.path));
}

/** A command as it's saved: trimmed, and without arguments when it opens something. */
export function finished(command: CustomCommand): CustomCommand {
  return {
    ...command,
    name: command.name.trim(),
    program: command.program.trim(),
    args: command.kind === "run" ? command.args : [],
  };
}

/** A command's program as it would run in the repository it's tried in, to see whether it can; null when that can't be told (values in it, and no repository to try it in). */
export function programToCheck(program: string, sample: CommandValues | null): string | null {
  const typed = program.trim();
  if (!typed) return null;
  if (!sample) return /\{[^{}]*\}/.test(typed) ? null : typed;
  return fill(typed, sample, () => "").trim() || null;
}
