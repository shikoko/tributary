// Custom commands, for the whole window: the list (with Tributary's other settings), making
// and changing one, and running one from a menu or the command palette, asking first when
// it should, with what it prints in the Activity panel or a message when it's done.
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { onCustomCommandOutput, remotes, runCustomCommand, stopCustomCommand } from "../api";
import type { ToastMessage } from "../components/Toast";
import { WarningIcon } from "../components/Icons";
import {
  CUSTOM_COMMANDS,
  TRUSTED_COMMANDS,
  blankCommand,
  commandLine,
  fingerprint,
  missingValue,
  placeholdersOf,
  prepare,
  readCommands,
  valuesFor,
  type CommandPlace,
  type CommandRepository,
  type CommandTarget,
  type CommandValues,
  type CustomCommand,
} from "../lib/customCommands";
import { customRuns, whyItFailed } from "../lib/customRuns";
import { useStoredState } from "../lib/settings";
import { useSubscription } from "./useWindowEvents";
import { t } from "../i18n";

/** A command being made or changed, in its window. */
export interface CommandEdit {
  command: CustomCommand;
  isNew: boolean;
}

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

  /** Read the repository's remotes' addresses (again). */
  const readAddresses = async (path: string): Promise<Record<string, string>> => {
    const found = Object.fromEntries((await remotes(path).catch(() => [])).map((remote) => [remote.name, remote.url]));
    addresses.current.set(path, found);
    return found;
  };

  /** Run it now: what it prints goes to the Activity panel, or (quiet) a message says how it went. */
  const launch = (command: CustomCommand, values: CommandValues) => {
    trust(command);
    const { program, args } = prepare(command, values);
    const id = nextRunId();
    customRuns.start({ id, name: command.name, line: commandLine(program, args), folder: values.folder, quiet: command.quiet });
    if (!command.quiet) {
      customRuns.show(id);
      showActivity();
    }
    const shownRun = { label: t("customCommands.showWhatItPrinted"), onClick: () => (customRuns.show(id), showActivity()) };
    runCustomCommand(id, values.folder, program, args)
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
    else launch(command, values);
  };

  return {
    list,
    save,
    remove,
    isTrusted,
    editing,
    /** Change `command`, or make a new one (offered in `place`, perhaps). */
    edit: (command: CustomCommand | null, place?: CommandPlace) => {
      if (command) setEditing({ command, isNew: false });
      else setEditing({ command: { ...blankCommand(null), places: place ? [place] : ["commit", "branch"] }, isNew: true });
    },
    closeEdit: () => setEditing(null),
    asking,
    /** Run the command asked about, with what was typed; `dontAskAgain`: it runs straight away from now on. */
    answer: (asked: Record<string, string>, dontAskAgain: boolean) => {
      if (!asking) return;
      setAsking(null);
      const command = dontAskAgain ? { ...asking.command, confirm: false } : asking.command;
      if (dontAskAgain) save(command);
      launch(command, { ...asking.values, asked });
    },
    cancelAsk: () => setAsking(null),
    pick,
    stop: (id: number) => void stopCustomCommand(id),
    /** The cached addresses of a repository's remotes, for what the menus show. */
    addressesOf: (path: string) => addresses.current.get(path) ?? {},
    readAddresses,
    openSettings,
  };
}

export type CustomCommands = ReturnType<typeof useCustomCommands>;

/** The window's custom commands, for the menus, dialogs and the Activity panel. */
export const CustomCommandsContext = createContext<CustomCommands | null>(null);

export function useCustomCommandsHere(): CustomCommands | null {
  return useContext(CustomCommandsContext);
}
