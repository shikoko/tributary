// Custom commands, for the whole window: the list (with Tributary's other settings), making
// and changing one (in Settings too), and running one from a menu or the command palette,
// asking first when it should, with what it prints in the Activity panel or a message when
// it's done. One that opens a file or a web page just opens it.
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { customProgramIsApp, onCustomCommandOutput, openCustomFile, remotes, repoSummary, runCustomCommand, stopCustomCommand } from "../api";
import type { ToastMessage } from "../components/Toast";
import { WarningIcon } from "../components/Icons";
import {
  CUSTOM_COMMANDS,
  TRUSTED_COMMANDS,
  blankCommand,
  commandLine,
  fill,
  fingerprint,
  folderName,
  missingValue,
  placeholdersOf,
  prepare,
  readCommands,
  repositoryFrom,
  runMode,
  valuesFor,
  type CommandPlace,
  type CommandRepository,
  type CommandStep,
  type CommandTarget,
  type CommandValues,
  type CustomCommand,
} from "../lib/customCommands";
import { customRuns, whyItFailed } from "../lib/customRuns";
import { openInBrowser } from "../lib/weblinks";
import { useStoredState } from "../lib/settings";
import { useSubscription } from "./useWindowEvents";
import { t } from "../i18n";

/**
 * A command being made or changed, in Settings: a new one step by step, or a saved one's
 * summary (`step` null) or one of its parts (`step`), on a page of its own.
 */
export interface CommandEdit {
  command: CustomCommand;
  isNew: boolean;
  step: CommandStep | null;
}

/** How trying a command from Settings went: its run (a program), or what opened, or why it couldn't. */
export type TryOutcome = { run: number } | { opened: string } | { error: string };

/** A command about to run that asks first: shown in its window (see RunCustomCommandDialog). */
export interface CommandAsk {
  command: CustomCommand;
  values: CommandValues;
  /** It came with imported settings, and hasn't run here yet. */
  imported: boolean;
}

interface Options {
  notify: (toast: ToastMessage) => void;
  /** Show the Activity panel (at the run asked for: see `customRuns.show`). */
  showActivity: () => void;
  /** Open Settings at Custom commands. */
  openSettings: () => void;
}

/** A run's id: any number no other run is using, small enough for the backend's. */
let lastId = Math.floor(Math.random() * 1_000_000);
const nextRunId = () => ++lastId;

export function useCustomCommands({ notify, showActivity, openSettings }: Options) {
  const [stored, setStored] = useStoredState<unknown>(CUSTOM_COMMANDS, []);
  const list = readCommands(stored);
  const [trusted, setTrusted] = useStoredState<string[]>(TRUSTED_COMMANDS, []);
  const [editing, setEditing] = useState<CommandEdit | null>(null);
  const [asking, setAsking] = useState<CommandAsk | null>(null);
  /** Each repository's remotes' addresses, by name, once read. */
  const addresses = useRef(new Map<string, Record<string, string>>());

  useSubscription(() => onCustomCommandOutput(({ id, text }) => customRuns.print(id, text)));

  const trust = useCallback(
    (command: CustomCommand) => setTrusted((now) => (now.includes(fingerprint(command)) ? now : [...now, fingerprint(command)])),
    [setTrusted],
  );
  const isTrusted = (command: CustomCommand) => trusted.includes(fingerprint(command));

  /** Save a command made or changed in Settings: it's known here from now on. */
  const save = (command: CustomCommand) => {
    setStored((now: unknown) => {
      const commands = readCommands(now);
      return commands.some((one) => one.id === command.id) ? commands.map((one) => (one.id === command.id ? command : one)) : [...commands, command];
    });
    trust(command);
  };
  const remove = (id: string) => setStored((now: unknown) => readCommands(now).filter((one) => one.id !== id));

  /**
   * Read the repository's remotes' addresses (again). The same function on every render: a
   * custom command's page in Settings reads them each time it's given a new one, and reading
   * them is a git command, which the Activity panel shows, which renders this again.
   */
  const readAddresses = useCallback(async (path: string): Promise<Record<string, string>> => {
    const found = Object.fromEntries((await remotes(path).catch(() => [])).map((remote) => [remote.name, remote.url]));
    addresses.current.set(path, found);
    return found;
  }, []);

  /**
   * Read a repository that may not be open, from its folder: its checked-out commit and branch,
   * and its remotes with their addresses, for a command kept to it that's set up in Settings
   * while another one is open. The same function on every render, like `readAddresses`.
   */
  const readRepository = useCallback(async (path: string): Promise<{ repository: CommandRepository; addresses: Record<string, string> }> => {
    const [summary, found] = await Promise.all([repoSummary(path).catch(() => null), remotes(path).catch(() => [])]);
    const known = Object.fromEntries(found.map((remote) => [remote.name, remote.url]));
    addresses.current.set(path, known);
    return { repository: repositoryFrom(path, summary?.found ? summary : null, found), addresses: known };
  }, []);

  /**
   * Open the file or web page `command` opens, with `values`: resolves to what opened (the
   * file, or the page's address), or rejects with why it couldn't.
   */
  const openIt = async (command: CustomCommand, values: CommandValues): Promise<string> => {
    const what = fill(command.program.trim(), values, () => "");
    if (command.kind === "web") {
      if (!/^https?:\/\/\S/i.test(what)) throw new Error(t("customCommands.addressIsntAWebPage", { address: what || "“”" }));
      openInBrowser(what);
      return what;
    }
    return openCustomFile(values.folder, what);
  };

  /**
   * Run it now: what it prints goes to the Activity panel (an app's too, shown as open while
   * it is), or (in the background) a message says how it went. A file or web page opens.
   */
  const launch = async (command: CustomCommand, values: CommandValues) => {
    trust(command);
    if (command.kind !== "run") {
      openIt(command, values).then(
        (opened) => notify({ text: t("customCommands.openedName", { name: command.kind === "web" ? command.name : folderName(opened) }) }),
        (error: unknown) =>
          notify({ text: t("customCommands.nameCouldntOpenError", { name: command.name, error: error instanceof Error ? error.message : String(error) }), icon: <WarningIcon size={14} /> }),
      );
      return;
    }
    const { program, args } = prepare(command, values);
    // Left to its program: whether that opens a window of its own.
    const opensAWindow = command.app === undefined && !command.quiet && (await customProgramIsApp(values.folder, program).catch(() => false));
    const app = runMode(command, opensAWindow) === "app";
    const id = nextRunId();
    customRuns.start({ id, name: command.name, line: commandLine(program, args), folder: values.folder, quiet: command.quiet, app });
    if (!command.quiet) {
      customRuns.show(id);
      showActivity();
    }
    const shownRun = { label: t("customCommands.showWhatItPrinted"), onClick: () => (customRuns.show(id), showActivity()) };
    runCustomCommand(id, values.folder, program, args, app)
      .then((end) => {
        customRuns.finish(id, end);
        if (end.stopped) notify({ text: t("customCommands.stoppedName", { name: command.name }) });
        else if (end.code !== 0) {
          const run = customRuns.get().runs.find((one) => one.id === id);
          const line = run && whyItFailed(run.output);
          notify({
            text: line ? t("customCommands.nameFailedLine", { name: command.name, line }) : t("customCommands.nameFailedWithExitCode", { name: command.name, code: String(end.code) }),
            icon: <WarningIcon size={14} />,
            action: shownRun,
          });
        } else if (command.quiet) notify({ text: t("customCommands.nameIsDone", { name: command.name }), action: shownRun });
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        customRuns.finish(id, { code: null, stopped: false, error: message });
        notify({ text: t("customCommands.nameCouldntStartError", { name: command.name, error: message }), icon: <WarningIcon size={14} /> });
      });
  };

  /**
   * Run `command` picked on `target` in `repository`: asked about first when it came with
   * imported settings and hasn't run here, when it's set to ask, or when it asks for values.
   */
  const pick = async (command: CustomCommand, target: CommandTarget, repository: CommandRepository) => {
    const { uses, asks } = placeholdersOf(command);
    const known = uses.has("remote") ? await readAddresses(repository.path) : (addresses.current.get(repository.path) ?? {});
    const values = valuesFor(repository, target, known);
    const missing = missingValue(command, values);
    if (missing) {
      notify({ text: missing, icon: <WarningIcon size={14} /> });
      return;
    }
    const imported = !isTrusted(command);
    if (imported || command.confirm || asks.length > 0) setAsking({ command, values, imported });
    else void launch(command, values);
  };

  /**
   * Try `command` from Settings, on `repository` as it is (its checked-out commit and branch),
   * with `asked` for the values it asks for: a program runs, what it prints kept as a run
   * (in the Activity panel too); a file or web page opens.
   */
  const tryIt = async (command: CustomCommand, repository: CommandRepository, asked: Record<string, string> = {}): Promise<TryOutcome> => {
    const { uses } = placeholdersOf(command);
    const known = uses.has("remote") ? await readAddresses(repository.path) : (addresses.current.get(repository.path) ?? {});
    const values = valuesFor(repository, { kind: "head" }, known, asked);
    const missing = missingValue(command, values);
    if (missing) return { error: missing };
    if (command.kind !== "run") {
      try {
        return { opened: await openIt(command, values) };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    }
    const { program, args } = prepare(command, values);
    const id = nextRunId();
    customRuns.start({ id, name: command.name.trim() || t("customCommands.customCommand"), line: commandLine(program, args), folder: values.folder, quiet: true, app: false });
    runCustomCommand(id, values.folder, program, args).then(
      (end) => customRuns.finish(id, end),
      (error: unknown) => customRuns.finish(id, { code: null, stopped: false, error: error instanceof Error ? error.message : String(error) }),
    );
    return { run: id };
  };

  return {
    list,
    save,
    remove,
    isTrusted,
    editing,
    /**
     * Change `command` in Settings (its summary), or make a new one, step by step (offered in
     * `place`, when it's set up from there).
     */
    edit: (command: CustomCommand | null, place?: CommandPlace) => {
      if (command) setEditing({ command, isNew: false, step: null });
      else setEditing({ command: { ...blankCommand(), places: [place ?? "palette"] }, isNew: true, step: null });
      openSettings();
    },
    /** Change one part of the command being changed (`step`), or go back to its summary (null). */
    editStep: (step: CommandStep | null) => setEditing((now) => (now ? { ...now, step } : now)),
    closeEdit: () => setEditing(null),
    tryIt,
    asking,
    /** Run the command asked about, with what was typed; `dontAskAgain`: it runs straight away from now on. */
    answer: (asked: Record<string, string>, dontAskAgain: boolean) => {
      if (!asking) return;
      setAsking(null);
      const command = dontAskAgain ? { ...asking.command, confirm: false } : asking.command;
      if (dontAskAgain) save(command);
      void launch(command, { ...asking.values, asked });
    },
    cancelAsk: () => setAsking(null),
    pick,
    stop: (id: number) => void stopCustomCommand(id),
    /** The cached addresses of a repository's remotes, for what the menus show. */
    addressesOf: (path: string) => addresses.current.get(path) ?? {},
    readAddresses,
    readRepository,
    openSettings,
  };
}

export type CustomCommands = ReturnType<typeof useCustomCommands>;

/** The window's custom commands, for the menus, dialogs and the Activity panel. */
export const CustomCommandsContext = createContext<CustomCommands | null>(null);

export function useCustomCommandsHere(): CustomCommands | null {
  return useContext(CustomCommandsContext);
}
