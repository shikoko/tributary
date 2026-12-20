// Setting up a custom command, on a page of its own in Settings: a new one step by step (what
// it does, what it runs, where it's started, its name), and a saved one as a summary of those
// same parts, each opening its step's own screen to change it.
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { CommandEdit, TryOutcome } from "../app/useCustomCommands";
import { shortcutLabel } from "../app/appCommand";
import { customProgramIsApp, customProgramRuns } from "../api/customCommands";
import { OFFERED, braceAt, complete, dropIndex, folderRunsOn, insertValue, moveArgument, offersFor, runWith, slashAfterFolder, token } from "../lib/commandSetup";
import {
  PLACES,
  RUN_MODES,
  STEPS,
  describeCommand,
  fill,
  fillParts,
  folderName,
  fromLine,
  inAMenu,
  joinLine,
  openQuote,
  optionWords,
  pickedForYou,
  placeholdersOf,
  programParts,
  programPlace,
  renamePlaceholder,
  repositoryFrom,
  runMode,
  samePath,
  shownRepository,
  stepProblem,
  suggestPlaceholder,
  suggestedName,
  valueParts,
  valuesFor,
  withRunMode,
  type CommandKind,
  type CommandPlace,
  type CommandRepository,
  type CommandStep,
  type CommandValues,
  type CustomCommand,
  type FilledPart,
  type Placeholder,
  type RunMode,
} from "../lib/customCommands";
import { useCustomRuns } from "../lib/customRuns";
import { relativeTo } from "../lib/paths";
import { isMac, isWindows } from "../lib/platform";
import { ActivityIcon, BracesIcon, CheckIcon, ChevronLeftIcon, ClockIcon, CloseIcon, FileIcon, FolderIcon, GripIcon, PlayIcon, PlusIcon, SearchIcon, WarningIcon, WindowIcon } from "./Icons";
import { KindIcon, PlacePicture } from "./PlacePicture";
import { SettingsPageButtons, useCloseSettings } from "./SettingsDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

export interface CommandSetupProps {
  edit: CommandEdit;
  /** The commands saved (no two can have the same name). */
  others: CustomCommand[];
  /**
   * The open repository, to show what a command would do there and to try it (when the command
   * is offered there); null with none open.
   */
  repository: CommandRepository | null;
  /** Its remotes' addresses, by name, as far as they're known. */
  addresses: Record<string, string>;
  /** The repositories Tributary knows (the recent and pinned ones), to keep a command to some of them. */
  known?: KnownRepository[];
  /** Read them (again), to show {remote} as it is. */
  readAddresses?: (path: string) => Promise<Record<string, string>>;
  /**
   * Read another repository from its folder, with its remotes' addresses: one the command is
   * kept to, when the open one isn't among them.
   */
  readRepository?: (path: string) => Promise<{ repository: CommandRepository; addresses: Record<string, string> }>;
  /** Its website, like "GitHub", for the pictures of the menus. */
  site: string;
  onSave: (command: CustomCommand) => void;
  onRemove: () => void;
  /** Change one part of a saved command, or go back to its summary (null). */
  onStep: (step: CommandStep | null) => void;
  /** Back to the list of commands. */
  onBack: () => void;
  tryIt: (command: CustomCommand, repository: CommandRepository, asked: Record<string, string>) => Promise<TryOutcome>;
  onStop: (run: number) => void;
}

/** A custom command's page in Settings: the steps for a new one, a saved one's summary, or one of its parts. */
export function CommandSetup(props: CommandSetupProps) {
  if (props.edit.isNew) return <NewCommand {...props} />;
  if (props.edit.step === null) return <CommandSummary {...props} />;
  return <ChangePart {...props} step={props.edit.step} />;
}

/** The repository a command's page tries it in, and what it fills in there, when that's shown. */
interface Shown {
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
function useShown({ repository: open, addresses: openAddresses, readAddresses, readRepository }: CommandSetupProps, command: CustomCommand): Shown {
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
function useOpensAWindow(command: CustomCommand, shown: Shown): boolean {
  const program = command.kind === "run" ? programToCheck(command.program, shown.values) : null;
  const path = shown.repository?.path ?? "";
  const [found, setFound] = useState<{ program: string; path: string; app: boolean } | null>(null);
  useEffect(() => {
    if (!program) return;
    let current = true;
    customProgramIsApp(path, program).then(
      (app) => current && setFound({ program, path, app }),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [program, path]);
  return found !== null && found.program === program && found.path === path && found.app;
}

/** The repository's name, to say where a try runs when the page doesn't show it: its values left unfilled, or another one's. */
function triedIn({ repository, sample, named }: Shown): string | null {
  if (!repository) return null;
  return named ?? (sample ? null : folderName(repository.path));
}

/** A command as it's saved: trimmed, and without arguments when it opens something. */
function finished(command: CustomCommand): CustomCommand {
  return {
    ...command,
    name: command.name.trim(),
    program: command.program.trim(),
    args: command.kind === "run" ? command.args : [],
  };
}

const STEP_LABELS: Record<CommandStep, () => string> = {
  kind: () => t("commandSetup.whatItDoes"),
  what: () => t("commandSetup.whatItRuns"),
  places: () => t("commandSetup.whereYouStartIt"),
  name: () => t("commandSetup.name"),
};

/** "‹ Custom commands": back where the page came from. */
function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="setup-back" onClick={onClick}>
      <ChevronLeftIcon size={12} />
      <span className="button-label">{label}</span>
    </button>
  );
}

/** Why it can't go on, under the screen. */
function Problem({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="setup-problem" role="alert">
      <WarningIcon size={14} />
      <span>{text}</span>
    </div>
  );
}

/** The question a step asks, and a line about it: the screen's heading, focused when it's shown. */
function Question({ title, hint, focus }: { title: string; hint?: ReactNode; focus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) heading.current?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <div className="setup-question">
      <h3 ref={heading} tabIndex={-1}>
        {title}
      </h3>
      {hint && <p>{hint}</p>}
    </div>
  );
}

/** One step's screen, the same whether it's a new command's step or a saved one's part being changed. */
function StepScreen({
  step,
  command,
  change,
  shown,
  open,
  known,
  site,
  tryIt,
  onStop,
  onEnter,
}: {
  step: CommandStep;
  command: CustomCommand;
  change: (part: Partial<CustomCommand>) => void;
  shown: Shown;
  /** The open repository, offered first among the ones to keep it to. */
  open: CommandRepository | null;
  known: KnownRepository[];
  site: string;
  tryIt: CommandSetupProps["tryIt"];
  onStop: (run: number) => void;
  /** Enter in a field: on to the next step, or save. */
  onEnter: () => void;
}) {
  const opensAWindow = useOpensAWindow(command, shown);
  if (step === "kind") return <KindStep kind={command.kind} onPick={(kind) => change({ kind })} />;
  if (step === "what") return <WhatStep command={command} change={change} shown={shown} tryIt={tryIt} onStop={onStop} onEnter={onEnter} />;
  if (step === "places") return <PlacesStep command={command} change={change} site={site} />;
  return <NameStep command={command} change={change} repository={open} known={known} opensAWindow={opensAWindow} onEnter={onEnter} />;
}

// ---- Step 1: what it does ----

const KIND_TEXT: Record<CommandKind, { name: () => string; what: () => string }> = {
  file: {
    name: () => t("commandSetup.openAFile"),
    what: () => t("commandSetup.opensAFileTheWayDoubleClicking"),
  },
  web: {
    name: () => t("commandSetup.openAWebPage"),
    what: () => t("commandSetup.opensALinkInYourBrowser"),
  },
  run: {
    name: () => t("commandSetup.runAProgram"),
    what: () => t("commandSetup.runsAProgramOrAScript"),
  },
};

/** A card saying what a command does: to pick, or (in the summary) to read. */
function KindCard({ kind, picked, onPick }: { kind: CommandKind; picked?: boolean; onPick?: () => void }) {
  const inner = (
    <>
      <span className="setup-card-icon">
        <KindIcon kind={kind} size={20} />
      </span>
      <span className="setup-card-text">
        <span className="setup-card-name">{KIND_TEXT[kind].name()}</span>
        <span className="setup-card-what">{KIND_TEXT[kind].what()}</span>
      </span>
    </>
  );
  if (!onPick) return <div className="setup-card">{inner}</div>;
  return (
    <button type="button" role="radio" aria-checked={picked} tabIndex={picked ? 0 : -1} className={`setup-card${picked ? " picked" : ""}`} onClick={onPick}>
      {inner}
    </button>
  );
}

function KindStep({ kind, onPick }: { kind: CommandKind; onPick: (kind: CommandKind) => void }) {
  const kinds: CommandKind[] = ["file", "web", "run"];
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const group = event.currentTarget;
    const next = kinds[(kinds.indexOf(kind) + step + kinds.length) % kinds.length];
    onPick(next);
    window.requestAnimationFrame(() => group.querySelector<HTMLElement>("[aria-checked=true]")?.focus());
  };
  return (
    <>
      <Question title={t("commandSetup.whatShouldItDo")} hint={t("commandSetup.youCanChangeItLater")} focus />
      <div className="setup-cards" role="radiogroup" aria-label={t("commandSetup.whatShouldItDo")} onKeyDown={move}>
        {kinds.map((each) => (
          <KindCard key={each} kind={each} picked={each === kind} onPick={() => onPick(each)} />
        ))}
      </div>
    </>
  );
}

// ---- Step 2: what it runs, or opens ----

/** What each value is, and its name on the buttons that put it in. */
const VALUE_TEXT: Record<Placeholder | "ask", { label: () => string; about: (name: ReactNode) => ReactNode[] }> = {
  folder: {
    label: () => t("customCommandDialog.folder"),
    about: (name) => tx("commandSetup.nameIsTheRepositorysFolderWithNo", { name }),
  },
  branch: {
    label: () => t("customCommandDialog.branch"),
    about: (name) => tx("commandSetup.nameIsTheBranchYouRightClick", { name }),
  },
  sha: {
    label: () => t("commandSetup.commitSha"),
    about: (name) => tx("commandSetup.nameIsTheCommitYouRightClick", { name }),
  },
  remote: {
    label: () => t("customCommandDialog.remoteAddress"),
    about: (name) => tx("commandSetup.nameIsTheAddressOfTheBranchs", { name }),
  },
  repository: {
    label: () => t("customCommandDialog.repositoryName"),
    about: (name) => tx("commandSetup.nameIsTheNameOfTheRepositorys", { name }),
  },
  ask: {
    label: () => t("customCommandDialog.askMe"),
    about: (name) => tx("commandSetup.namePutsInAValueYouType", { name }),
  },
};

/** A repository's folder, to show what {folder} is like when no repository's values are shown. */
const FOLDER_EXAMPLE = isWindows ? "D:\\Projects\\studio" : isMac ? "/Users/maya/studio" : "/home/maya/studio";

/** What a value is on the open repository, to show beside it. */
function valueHere(name: Placeholder | "ask", sample: CommandValues | null): string | null {
  if (!sample || name === "ask") return null;
  return sample[name];
}

/** A command's line, file or address as it's typed, with the values offered after a "{" and buttons that put them in. */
function ValueBox({
  value,
  onChange,
  multiline,
  label,
  placeholder,
  sample,
  spaced,
  chooser,
  fixed = 0,
  onEnter,
  boxRef,
}: {
  value: string;
  onChange: (value: string) => void;
  multiline: boolean;
  label: string;
  placeholder?: string;
  sample: CommandValues | null;
  /** A command line: a value put after an argument is an argument of its own. */
  spaced: boolean;
  /** "Choose a program…", at the end of the buttons. */
  chooser?: ReactNode;
  /** How many times what's typed has been fixed from a warning: each time, a check shows on it for a moment. */
  fixed?: number;
  onEnter: () => void;
  boxRef?: (box: HTMLTextAreaElement | HTMLInputElement | null) => void;
}) {
  const box = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const [brace, setBrace] = useState<{ from: number; typed: string } | null>(null);
  const [active, setActive] = useState(0);
  const [explained, setExplained] = useState<Placeholder | "ask" | null>(null);
  const selectNext = useRef<[number, number] | null>(null);
  const valueLabel = t("customCommandDialog.value");
  const offers = brace ? offersFor(brace.typed) : [];
  const listId = `setup-values-${label.replace(/\W+/g, "-")}`;

  // Where the cursor goes once a value is in: as soon as it's drawn.
  useLayoutEffect(() => {
    const element = box.current;
    const range = selectNext.current;
    if (!element || !range) return;
    selectNext.current = null;
    element.focus();
    element.setSelectionRange(range[0], range[1]);
  }, [value]);

  // A long line grows the box, rather than scrolling in it.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !multiline) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + 2}px`;
  }, [value, multiline]);

  const look = (element: HTMLTextAreaElement | HTMLInputElement) => {
    const found = element.selectionStart === element.selectionEnd ? braceAt(element.value, element.selectionStart ?? 0) : null;
    setBrace(found && offersFor(found.typed).length > 0 ? found : null);
    setActive(0);
  };

  const pick = (name: Placeholder | "ask") => {
    const element = box.current;
    if (!element || !brace) return;
    const next = complete(value, brace.from, element.selectionStart ?? value.length, name, valueLabel);
    selectNext.current = next.select;
    setBrace(null);
    onChange(next.value);
  };

  const insert = (name: Placeholder | "ask") => {
    const element = box.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const next = insertValue(value, start, end, token(name, valueLabel), spaced);
    selectNext.current = next.select;
    onChange(next.value);
  };

  const keys = (event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (brace && offers.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setActive((now) => (now + (event.key === "ArrowDown" ? 1 : offers.length - 1)) % offers.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pick(offers[Math.min(active, offers.length - 1)]);
        return;
      }
      if (event.key === "Escape") {
        // Only the list closes, not the page.
        event.preventDefault();
        event.stopPropagation();
        setBrace(null);
        return;
      }
    }
    if (event.key === "Enter") {
      // One line: Enter goes on, rather than starting another.
      event.preventDefault();
      onEnter();
    }
  };

  const shared = {
    ref: (element: (HTMLTextAreaElement & HTMLInputElement) | null) => {
      box.current = element;
      boxRef?.(element);
    },
    className: `text-input setup-value-box${multiline ? " multiline" : ""}`,
    value,
    placeholder,
    "aria-label": label,
    role: "combobox",
    "aria-expanded": Boolean(brace),
    "aria-controls": listId,
    "aria-autocomplete": "list" as const,
    "aria-activedescendant": brace ? `${listId}-${offers[active]}` : undefined,
    spellCheck: false,
    autoCapitalize: "off",
    autoCorrect: "off",
    onChange: (event: { target: HTMLTextAreaElement | HTMLInputElement }) => {
      onChange(multiline ? event.target.value.replace(/\r?\n/g, " ") : event.target.value);
      look(event.target);
    },
    onKeyDown: keys,
    onKeyUp: (event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home" || event.key === "End") look(event.currentTarget);
    },
    onClick: (event: { currentTarget: HTMLTextAreaElement | HTMLInputElement }) => look(event.currentTarget),
    onBlur: () => setBrace(null),
  };

  return (
    <div className="setup-value-field">
      <div className="setup-value-wrap">
        {multiline ? <textarea {...shared} rows={1} /> : <input {...shared} />}
        {fixed > 0 && (
          <span key={fixed} className="setup-fixed">
            <CheckIcon size={12} />
            <span className="setup-hidden" role="status">
              {t("commandSetup.itCanRunNow")}
            </span>
          </span>
        )}
        {brace && offers.length > 0 && (
          <div className="setup-offers" id={listId} role="listbox" aria-label={t("commandSetup.valuesTributaryFillsIn")}>
            {offers.map((name, index) => (
              <div
                key={name}
                id={`${listId}-${name}`}
                role="option"
                aria-selected={index === active}
                className={`setup-offer${index === active ? " active" : ""}`}
                // The box keeps the focus, and the cursor its place.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => pick(name)}
              >
                <code>{name === "ask" ? `{ask:${valueLabel}}` : `{${name}}`}</code>
                <span>{VALUE_TEXT[name].label()}</span>
                <em>{valueHere(name, sample) ?? ""}</em>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="setup-putin">
        <span className="setup-putin-label">{t("commandSetup.putIn")}</span>
        {(["folder", "branch", "sha", "remote", "repository", "ask"] as const).map((name) => (
          <button
            key={name}
            type="button"
            className="setup-chip"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insert(name)}
            onMouseEnter={() => setExplained(name)}
            onMouseLeave={() => setExplained((now) => (now === name ? null : now))}
            onFocus={() => setExplained(name)}
            onBlur={() => setExplained((now) => (now === name ? null : now))}
          >
            <span className="chip-text">{VALUE_TEXT[name].label()}</span>
            {name !== "ask" && <code>{`{${name}}`}</code>}
          </button>
        ))}
        {chooser && <span className="setup-chooser">{chooser}</span>}
      </div>
      <div className="setup-explained" aria-live="polite">
        {explained && <Explained name={explained} sample={sample} />}
      </div>
    </div>
  );
}

/** A line about a value: what it is, and what it is here. */
function Explained({ name, sample }: { name: Placeholder | "ask"; sample: CommandValues | null }) {
  const here = valueHere(name, sample);
  const shown = name === "ask" ? t("customCommandDialog.askMe") : <code>{`{${name}}`}</code>;
  // With no repository's values shown, a folder like one of them.
  if (name === "folder" && !here) return <>{tx("commandSetup.nameIsTheRepositorysFolderLike", { name: shown, example: <code>{FOLDER_EXAMPLE}</code> })}</>;
  return (
    <>
      {VALUE_TEXT[name].about(shown)}
      {here && <> {tx("commandSetup.hereItsValue", { value: <code>{here}</code> })}</>}
    </>
  );
}

/**
 * Values Tributary doesn't know, each with the one that was most likely meant; a quote that
 * isn't closed (in `typed`); a name right after {folder}, with no slash between (in `path`).
 */
function Mistakes({
  command,
  typed,
  path,
  onRename,
  onAddSlash,
}: {
  command: CustomCommand;
  typed: string;
  path: string;
  onRename: (from: string, to: Placeholder) => void;
  onAddSlash: () => void;
}) {
  const { unknown } = placeholdersOf(command);
  const guessed = unknown.flatMap((written) => {
    const name = /^\{([^:}]+)\}$/.exec(written)?.[1];
    const meant = name ? suggestPlaceholder(name) : null;
    return name && meant ? [{ written, name, meant }] : [];
  });
  const rest = unknown.filter((written) => !guessed.some((one) => one.written === written));
  return (
    <>
      {guessed.map(({ written, name, meant }) => (
        <div key={written} className="setup-warning">
          <WarningIcon size={14} />
          <span>
            {tx("commandSetup.tributaryDoesntKnowNameDidYou", {
              name: <code>{written}</code>,
              meant: <code>{`{${meant}}`}</code>,
            })}
          </span>
          <Button kind="outline" size="small" onClick={() => onRename(name, meant)}>
            {t("commandSetup.useName", { name: `{${meant}}` })}
          </Button>
        </div>
      ))}
      {rest.length > 0 && (
        <div className="setup-warning">
          <WarningIcon size={14} />
          <span>
            {t("customCommandDialog.tributaryDoesntFillInPlaceholders", {
              count: rest.length,
              placeholders: rest.join(", "),
            })}
          </span>
        </div>
      )}
      {openQuote(typed) && (
        <div className="setup-warning">
          <WarningIcon size={14} />
          <span>{t("commandSetup.aQuoteIsntClosed")}</span>
        </div>
      )}
      {folderRunsOn(path) && (
        <div className="setup-warning">
          <WarningIcon size={14} />
          <span>{tx("commandSetup.nameDoesntEndWithASlashSo", { name: <code>{"{folder}"}</code> })}</span>
          <Button kind="outline" size="small" onClick={onAddSlash}>
            {t("commandSetup.addTheSlash")}
          </Button>
        </div>
      )}
    </>
  );
}

/** Text with its values filled in, the values picked out. */
function Filled({ parts }: { parts: FilledPart[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.kind === "typed" ? (
          <span key={index}>{part.text}</span>
        ) : (
          <span key={index} className={part.kind === "value" ? "setup-filled" : "setup-unfilled"}>
            {part.text}
          </span>
        ),
      )}
    </>
  );
}

const MISSING = (name: string) => (name.startsWith("ask:") ? `<${name.slice(4)}>` : `{${name}}`);

/** The values a preview fills in: the repository's, or (for every repository, or several) each one as it's typed. */
function previewValues(sample: CommandValues | null): CommandValues {
  return (
    sample ?? {
      sha: "{sha}",
      branch: "{branch}",
      remote: "{remote}",
      folder: "{folder}",
      repository: "{repository}",
      asked: {},
    }
  );
}

/** Where a program, a file or a folder is, under its name: "in C:\Tools", "in the repository". */
function Where({ path, kind }: { path: string; kind: "program" | "file" }) {
  const { folder } = programParts(path);
  const place = programPlace(path);
  if (kind === "program" && place === "search") return <>{t("commandSetup.foundByItsNameLikeIn")}</>;
  if (place === "repository" || (kind === "file" && place === "search")) {
    const inside = folder.replace(/^\.[\\/]?/, "");
    return inside ? (
      <>
        {tx("commandSetup.inFolderInTheRepository", {
          folder: <code>{inside}</code>,
        })}
      </>
    ) : (
      <>{t("commandSetup.inTheRepositorysFolder")}</>
    );
  }
  return <>{tx("commandSetup.inFolder", { folder: <code>{folder}</code> })}</>;
}

/**
 * What a command runs or opens, with the open repository's values: the program, then its
 * arguments; or the file, or the page. With `onArgs`, each argument is in a box of its own, to
 * change, move, fill in, take out, or add one.
 */
export function CommandPreview({ command, sample, onArgs }: { command: CustomCommand; sample: CommandValues | null; onArgs?: (args: string[]) => void }) {
  const values = previewValues(sample);
  if (command.kind === "web") {
    const address = command.program.trim();
    const host = /^https?:\/\/([^/?#\s]+)/i.exec(address)?.[1];
    return (
      <div className="setup-preview">
        <div className="setup-preview-head">
          <span className="setup-preview-icon">
            <KindIcon kind="web" size={17} />
          </span>
          <span className="setup-preview-text">
            <span className="setup-preview-name plain">{host ? <Filled parts={fillParts(host, values, MISSING)} /> : t("commandSetup.aWebPage")}</span>
            <code className="setup-preview-where">
              <Filled parts={fillParts(address, values, MISSING)} />
            </code>
          </span>
        </div>
      </div>
    );
  }
  if (command.kind === "file") {
    const file = command.program.trim();
    const { name } = programParts(file);
    return (
      <div className="setup-preview">
        <div className="setup-preview-head">
          <span className="setup-preview-icon">
            <KindIcon kind="file" size={17} />
          </span>
          <span className="setup-preview-text">
            <span className="setup-preview-name">
              <Filled parts={fillParts(name, values, MISSING)} />
            </span>
            <span className="setup-preview-where">
              <Where
                path={fillParts(file, values, MISSING)
                  .map((part) => part.text)
                  .join("")}
                kind="file"
              />
            </span>
          </span>
        </div>
      </div>
    );
  }
  const program = command.program.trim();
  const { name } = programParts(program);
  return (
    <div className="setup-preview">
      <div className="setup-preview-head">
        <span className="setup-preview-icon">
          <KindIcon kind="run" size={17} />
        </span>
        <span className="setup-preview-text">
          <span className="setup-preview-name">
            <Filled parts={fillParts(name, values, MISSING)} />
          </span>
          <span className="setup-preview-where">
            <Where
              path={fillParts(program, values, MISSING)
                .map((part) => part.text)
                .join("")}
              kind="program"
            />
          </span>
        </span>
      </div>
      <div className="setup-args">
        <span className="setup-args-title">
          {command.args.length === 0
            ? t("commandSetup.withNoArguments")
            : t("commandSetup.withTheseCountArguments", {
                count: command.args.length,
              })}
        </span>
        {onArgs ? (
          <ArgumentBoxes args={command.args} onArgs={onArgs} sample={sample} />
        ) : command.args.length > 0 && (
          <ol className="setup-arg-list">
            {command.args.map((arg, index) => (
              <li key={index}>
                <span className="setup-arg-number" aria-hidden="true">
                  {index + 1}
                </span>
                <code>{arg === "" ? <span className="setup-unfilled">""</span> : <Filled parts={fillParts(arg, values, MISSING)} />}</code>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

/** A row being dragged: from where, to where it would land, how far it's moved, and the rows' places when it started. */
interface Dragging {
  from: number;
  to: number;
  moved: number;
  /** Each row's middle and height, when the drag started. */
  rows: { middle: number; height: number }[];
  startY: number;
}

/**
 * A program's arguments, each in a box of its own: changed there, moved by its handle (dragged,
 * or with the arrow keys), a value put in from its { } menu, taken out with ×, or one added at
 * the end. A box with values in it says what it fills in as on the open repository.
 */
function ArgumentBoxes({ args, onArgs, sample }: { args: string[]; onArgs: (args: string[]) => void; sample: CommandValues | null }) {
  // One added and not typed in yet: a box of its own, not an argument until something's in it.
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<number | null>(null);
  const [drag, setDrag] = useState<Dragging | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const shownText = useRef<(HTMLSpanElement | null)[]>([]);
  const grips = useRef<(HTMLButtonElement | null)[]>([]);
  const addButton = useRef<HTMLButtonElement>(null);
  // Where the cursor was in each box, to put a value there from its menu.
  const carets = useRef(new Map<number, [number, number]>());
  const focusNext = useRef<{ index: number; on: "box" | "grip" | "add"; select?: [number, number] } | null>(null);
  const valueLabel = t("customCommandDialog.value");
  const values = previewValues(sample);
  const rows = adding ? [...args, ""] : args;

  useLayoutEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    if (want.on === "add") return addButton.current?.focus();
    const element = want.on === "box" ? boxes.current[want.index] : grips.current[want.index];
    element?.focus();
    if (want.select && element instanceof HTMLInputElement) element.setSelectionRange(want.select[0], want.select[1]);
  });

  const set = (index: number, text: string) => {
    if (index === args.length) {
      if (text === "") return;
      setAdding(false);
      onArgs([...args, text]);
      return;
    }
    onArgs(args.map((arg, at) => (at === index ? text : arg)));
  };
  const remove = (index: number, focus: boolean) => {
    carets.current.clear();
    // One added and not typed in yet goes too, as it does when the focus leaves it.
    setAdding(false);
    if (index < args.length) onArgs(args.filter((_, at) => at !== index));
    const left = index < args.length ? args.length - 1 : args.length;
    if (focus) focusNext.current = left > 0 ? { index: Math.min(index, left - 1), on: "box" } : { index: 0, on: "add" };
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= args.length || from >= args.length) return;
    carets.current.clear();
    onArgs(moveArgument(args, from, to));
    focusNext.current = { index: to, on: "grip" };
  };
  const put = (index: number, name: Placeholder | "ask") => {
    const text = rows[index] ?? "";
    const [start, end] = carets.current.get(index) ?? [text.length, text.length];
    const next = insertValue(text, start, end, token(name, valueLabel), false);
    setMenu(null);
    set(index, next.value);
    focusNext.current = { index, on: "box", select: next.select };
  };
  const add = () => {
    setAdding(true);
    focusNext.current = { index: args.length, on: "box" };
  };
  // The values shown under the box, picked out, scroll with what's typed.
  const follow = (index: number) => {
    const box = boxes.current[index];
    const shown = shownText.current[index];
    if (box && shown) shown.scrollLeft = box.scrollLeft;
    if (box) carets.current.set(index, [box.selectionStart ?? box.value.length, box.selectionEnd ?? box.value.length]);
  };

  const startDrag = (event: PointerEvent<HTMLButtonElement>, index: number) => {
    if (event.button !== 0 || index >= args.length || !list.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const items = [...list.current.querySelectorAll<HTMLElement>(":scope > .setup-arg-row")];
    const gap = items.length > 1 ? items[1].getBoundingClientRect().top - items[0].getBoundingClientRect().bottom : 0;
    setDrag({
      from: index,
      to: index,
      moved: 0,
      startY: event.clientY,
      rows: items.map((item) => {
        const box = item.getBoundingClientRect();
        return { middle: box.top + box.height / 2, height: box.height + gap };
      }),
    });
  };
  /** Where the dragged one would land with the pointer at `y`. */
  const landing = (drag: Dragging, y: number): number =>
    dropIndex(
      drag.rows.slice(0, args.length).map((row) => row.middle),
      drag.from,
      drag.rows[drag.from].middle + y - drag.startY,
    );
  const dragTo = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    setDrag({ ...drag, moved: event.clientY - drag.startY, to: landing(drag, event.clientY) });
  };
  // Where the pointer is let go, not where the last move drawn had it: a quick one can be ahead of it.
  const drop = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    setDrag(null);
    const to = landing(drag, event.clientY);
    if (to !== drag.from) move(drag.from, to);
  };
  // How far each row is moved while one is dragged: the dragged one with the pointer, the ones it passed out of its way.
  const offset = (index: number): number => {
    if (!drag) return 0;
    if (index === drag.from) return drag.moved;
    const height = drag.rows[drag.from].height;
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -height;
    if (drag.to < drag.from && index >= drag.to && index < drag.from) return height;
    return 0;
  };

  return (
    <>
      {rows.length > 0 && (
        <ol className={`setup-arg-boxes${drag ? " dragging" : ""}`} ref={list} aria-label={t("commandSetup.arguments")}>
          {rows.map((arg, index) => {
            const number = String(index + 1);
            const parts = valueParts(arg);
            // What it fills in as here, when a value here is filled in.
            const filled = sample && parts.some((part) => part.value) ? fillParts(arg, values, MISSING) : null;
            const fills = filled?.some((part) => part.kind === "value") ? filled : null;
            const moved = offset(index);
            return (
              <li
                key={index}
                className={`setup-arg-row${drag?.from === index ? " lifted" : ""}`}
                style={moved ? { transform: `translateY(${moved}px)` } : undefined}
              >
                <button
                  type="button"
                  className="setup-arg-grip"
                  ref={(element) => {
                    grips.current[index] = element;
                  }}
                  aria-label={t("commandSetup.moveArgumentNumber", { number })}
                  title={t("commandSetup.dragItOrUseTheArrowKeys")}
                  disabled={index >= args.length || args.length < 2}
                  // Pressing a button in a box's row (its handle, { } or ×) leaves the focus in
                  // the box, as a Mac does anyway (a click doesn't focus a button there): an
                  // empty box goes when the focus leaves its row.
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerDown={(event) => startDrag(event, index)}
                  onPointerMove={dragTo}
                  onPointerUp={drop}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(event) => {
                    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                    if (!step) return;
                    event.preventDefault();
                    move(index, index + step);
                  }}
                >
                  <GripIcon size={13} />
                </button>
                <span className="setup-arg-number" aria-hidden="true">
                  {number}
                </span>
                <span className="setup-arg-field">
                  <span
                    className="setup-arg-shown"
                    aria-hidden="true"
                    ref={(element) => {
                      shownText.current[index] = element;
                    }}
                  >
                    {parts.map((part, at) => (
                      <span key={at} className={part.value ? "setup-arg-value" : undefined}>
                        {part.text}
                      </span>
                    ))}
                  </span>
                  <input
                    className="text-input setup-arg-box"
                    ref={(element) => {
                      boxes.current[index] = element;
                    }}
                    value={arg}
                    aria-label={t("commandSetup.argumentNumber", { number })}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    onChange={(event) => set(index, event.target.value)}
                    onInput={() => follow(index)}
                    onScroll={() => follow(index)}
                    onSelect={() => follow(index)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        // The next one, or a new one after the last.
                        event.preventDefault();
                        if (index < args.length - 1) focusNext.current = { index: index + 1, on: "box" };
                        else if (arg !== "") add();
                        setMenu(null);
                      }
                    }}
                    onBlur={(event) => {
                      follow(index);
                      // An empty one goes, unless it's its own menu that's being used.
                      const row = event.currentTarget.closest(".setup-arg-row");
                      if (arg === "" && !(event.relatedTarget instanceof Node && row?.contains(event.relatedTarget))) remove(index, false);
                    }}
                  />
                </span>
                <ValueMenu
                  open={menu === index}
                  label={t("commandSetup.putAValueInArgumentNumber", { number })}
                  onOpen={(open) => setMenu(open ? index : null)}
                  onPick={(name) => put(index, name)}
                />
                <button
                  type="button"
                  className="setup-arg-remove"
                  aria-label={t("commandSetup.takeOutArgumentNumber", { number })}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => remove(index, true)}
                >
                  <CloseIcon size={12} />
                </button>
                {fills && (
                  <span className="setup-arg-fills">
                    {tx("commandSetup.fillsInAsValue", {
                      value: (
                        <code>
                          <Filled parts={fills} />
                        </code>
                      ),
                    })}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {!adding && (
        <Button kind="link" className="setup-arg-add" ref={addButton} onClick={add}>
          <PlusIcon size={12} />
          {t("commandSetup.addAnArgument")}
        </Button>
      )}
    </>
  );
}

/** An argument's { } button, and the values it puts in. */
function ValueMenu({
  open,
  label,
  onOpen,
  onPick,
}: {
  open: boolean;
  label: string;
  onOpen: (open: boolean) => void;
  onPick: (name: Placeholder | "ask") => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  // Above the button when there isn't room for it below, in what scrolls.
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    if (!open) return setUp(false);
    const element = menu.current;
    const room = element?.closest(".settings-panel")?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    const box = element?.getBoundingClientRect();
    if (box && box.bottom > room.bottom && box.top - box.height - 40 > room.top) setUp(true);
    items.current[0]?.focus();
  }, [open]);
  const close = () => {
    onOpen(false);
    button.current?.focus();
  };
  return (
    <span
      className="setup-arg-put"
      onBlur={(event) => {
        if (open && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) onOpen(false);
      }}
    >
      <button
        type="button"
        ref={button}
        className={`setup-arg-put-button${open ? " open" : ""}`}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        // The focus stays in the argument's box until the menu takes it (see ArgumentBoxes),
        // and comes back here when this closes the menu, from its first item.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (open ? close() : onOpen(true))}
      >
        <BracesIcon size={13} />
      </button>
      {open && (
        <div
          className={`context-menu setup-arg-menu${up ? " up" : ""}`}
          ref={menu}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={(event) => {
            const at = items.current.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : OFFERED.length - 1;
              items.current[(at + step) % OFFERED.length]?.focus();
            } else if (event.key === "Escape") {
              // Only the menu closes, not the page.
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "Tab") onOpen(false);
          }}
        >
          {OFFERED.map((name, index) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              className="menu-item"
              tabIndex={-1}
              ref={(element) => {
                items.current[index] = element;
              }}
              // The box keeps its cursor's place.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(name)}
            >
              <span className="menu-label">{VALUE_TEXT[name].label()}</span>
              {name !== "ask" && <code className="menu-detail">{`{${name}}`}</code>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** "On main, it runs:", "In studio, on main, it runs:" (`named`: the repository, when it's said), or "It opens:" with nothing filled in. */
function previewLabel(kind: CommandKind, sample: CommandValues | null, named: string | null): string {
  const branch = sample?.branch ?? null;
  if (named) {
    if (kind === "run") return branch ? t("commandSetup.inRepositoryOnBranchItRuns", { repository: named, branch }) : t("commandSetup.inRepositoryItRuns", { repository: named });
    return branch ? t("commandSetup.inRepositoryOnBranchItOpens", { repository: named, branch }) : t("commandSetup.inRepositoryItOpens", { repository: named });
  }
  if (kind === "run") return branch ? t("customCommandDialog.onBranchItRuns", { branch }) : t("customCommandDialog.itRuns");
  return branch ? t("commandSetup.onBranchItOpens", { branch }) : t("commandSetup.itOpens");
}

/** Where a saved command's values are from, above them: "In studio, on main:". */
function shownIn(repository: string, branch: string | null): string {
  return branch ? t("commandSetup.inRepositoryOnBranch", { repository, branch }) : t("commandSetup.inRepository", { repository });
}

/** The repository's folder, in a path picked from it, as `{folder}`-free relative path; or the whole path. */
function pickedPath(picked: string, repository: CommandRepository | null, prefix: string): string {
  const inside = repository ? relativeTo(repository.path, picked) : null;
  return inside ? `${prefix}${inside}` : picked;
}

function WhatStep({
  command,
  change,
  shown,
  tryIt,
  onStop,
  onEnter,
}: {
  command: CustomCommand;
  change: (part: Partial<CustomCommand>) => void;
  shown: Shown;
  tryIt: CommandSetupProps["tryIt"];
  onStop: (run: number) => void;
  onEnter: () => void;
}) {
  const { repository, sample } = shown;
  // The line as typed (its quotes and spaces kept while it's typed), read into the program and its arguments.
  const [line, setLine] = useState(() => (command.kind === "run" && command.program ? joinLine([command.program, ...command.args]) : command.program));
  const typed = (text: string) => {
    setLine(text);
    change(command.kind === "run" ? fromLine(text) : { program: text, args: [] });
  };
  const rename = (from: string, to: Placeholder) => typed(renamePlaceholder(line, from, to));

  // A program that can't run by itself (a document like a .uproject, or a folder), found out as it's typed.
  const program = command.kind === "run" ? programToCheck(command.program, shown.values) : null;
  const [cantRun, setCantRun] = useState<string | null>(null);
  const path = repository?.path ?? "";
  useEffect(() => {
    if (!program) return;
    let current = true;
    const timer = window.setTimeout(() => {
      customProgramRuns(path, program).then(
        (runs) => current && setCantRun(runs ? null : program),
        () => {},
      );
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [program, path]);
  // Fixed: the warning goes, and a check shows on the line for a moment.
  const [fixed, setFixed] = useState(0);
  const [going, setGoing] = useState<string | null>(null);
  useEffect(() => {
    if (!going) return;
    const timer = window.setTimeout(() => setGoing(null), 400);
    return () => window.clearTimeout(timer);
  }, [going]);
  const warned = cantRun !== null && cantRun === program ? cantRun : null;
  const runItWith = async () => {
    const picked = await open({
      title: t("customCommandDialog.chooseTheProgram"),
      multiple: false,
      directory: false,
    });
    if (typeof picked !== "string") return;
    setGoing(warned);
    setFixed((count) => count + 1);
    typed(runWith(pickedPath(picked, repository, "./"), command));
  };
  const openItInstead = () => {
    const file = command.program.trim();
    setLine(file);
    change({ kind: "file", program: file, args: [] });
  };

  const choose = async () => {
    const picked = await open({
      title: command.kind === "run" ? t("customCommandDialog.chooseTheProgram") : t("commandSetup.chooseTheFile"),
      multiple: false,
      directory: false,
      defaultPath: repository?.path,
    });
    if (typeof picked !== "string") return;
    if (command.kind === "run") {
      // A script in the repository: by its place in it, so it works in every copy of it.
      const program = pickedPath(picked, repository, "./");
      typed(joinLine([program, ...fromLine(line).args]));
    } else typed(pickedPath(picked, repository, ""));
  };

  const title =
    command.kind === "run" ? t("commandSetup.whatShouldItRun") : command.kind === "file" ? t("commandSetup.whichFileShouldItOpen") : t("commandSetup.whichWebPageShouldIt");
  const hint =
    command.kind === "run"
      ? t("commandSetup.typeItAsYouWouldIn")
      : command.kind === "file"
        ? t("commandSetup.aFileInTheRepository")
        : tx("commandSetup.itsAddressWithValuesLike", {
            branch: <code>{"{branch}"}</code>,
          });
  const label = command.kind === "run" ? t("commandSetup.commandLine") : command.kind === "file" ? t("commandSetup.file") : t("commandSetup.address");
  const chooser =
    command.kind === "web" ? undefined : (
      <Button kind="link" onClick={() => void choose()}>
        <FolderIcon size={13} />
        {command.kind === "run" ? t("commandSetup.chooseAProgram") : t("commandSetup.chooseAFile")}
      </Button>
    );
  return (
    <>
      <Question title={title} hint={hint} />
      <ValueBox
        value={line}
        onChange={typed}
        multiline={command.kind === "run"}
        label={label}
        placeholder={command.kind === "web" ? "https://" : undefined}
        sample={sample}
        spaced={command.kind === "run"}
        chooser={chooser}
        fixed={fixed}
        onEnter={onEnter}
        boxRef={(box) => {
          if (box && !box.dataset.focused) {
            box.dataset.focused = "yes";
            box.focus({ preventScroll: true });
          }
        }}
      />
      <Mistakes
        command={command}
        typed={command.kind === "run" ? line : ""}
        path={command.kind === "web" ? "" : line}
        onRename={rename}
        onAddSlash={() => typed(slashAfterFolder(line, isWindows))}
      />
      {(warned ?? going) && (
        <NotAProgram name={folderName(warned ?? going ?? "")} args={command.args} going={!warned} onRunItWith={() => void runItWith()} onOpenIt={openItInstead} />
      )}
      {command.program.trim() && (
        <TryScope>
          <div className="setup-result">
            <div className="setup-result-head">
              <span>{previewLabel(command.kind, sample, shown.named)}</span>
              <TryIt command={command} shown={shown} tryIt={tryIt} onStop={onStop} />
            </div>
            <CommandPreview command={command} sample={sample} onArgs={command.kind === "run" ? (args) => typed(joinLine([command.program.trim(), ...args])) : undefined} />
            <TryOutput />
          </div>
        </TryScope>
      )}
    </>
  );
}

/** A command's program as it would run in the repository it's tried in, to see whether it can; null when that can't be told (values in it, and no repository to try it in). */
function programToCheck(program: string, sample: CommandValues | null): string | null {
  const typed = program.trim();
  if (!typed) return null;
  if (!sample) return /\{[^{}]*\}/.test(typed) ? null : typed;
  return fill(typed, sample, () => "").trim() || null;
}

/**
 * What's typed as the program is a file that can't run by itself (a .uproject, say): the two
 * ways to start it, by running the program that opens it with the file as its first argument,
 * or opening the file as double-clicking it does (with no arguments). `going`: it's been
 * fixed, and goes.
 */
export function NotAProgram({ name, args, going, onRunItWith, onOpenIt }: { name: string; args: string[]; going: boolean; onRunItWith: () => void; onOpenIt: () => void }) {
  return (
    <div className={`setup-not-program${going ? " going" : ""}`}>
      <div className="setup-not-program-box" role={going ? undefined : "alert"}>
        <div className="setup-not-program-head">
          <WarningIcon size={15} />
          <span>{tx("commandSetup.nameIsntAProgramSoIt", { name: <b>{name}</b> })}</span>
        </div>
        <p>
          {args.length > 0
            ? tx("commandSetup.runTheProgramThatOpensItWhichLeavesOut", { args: <code>{joinLine(args)}</code> })
            : t("commandSetup.runTheProgramThatOpensIt")}
        </p>
        <div className="setup-not-program-actions">
          <Button kind="outline" size="small" onClick={onRunItWith} disabled={going}>
            <FolderIcon size={13} />
            {t("commandSetup.chooseTheProgramThatOpensIt")}
          </Button>
          <Button kind="outline" size="small" onClick={onOpenIt} disabled={going}>
            <FileIcon size={13} />
            {t("commandSetup.openItAsAFileInstead")}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---- Trying it ----

/** How the last try went (and on which branch, in which repository when it's said), shared by the button and the output under it. */
interface Tried {
  outcome: TryOutcome;
  branch: string | null;
  named: string | null;
}

const TriedContext = createContext<{
  tried: Tried | null;
  setTried: (tried: Tried) => void;
} | null>(null);

/** Where a screen's "Try it" and what it printed share how it went. */
function TryScope({ children }: { children: ReactNode }) {
  const [tried, setTried] = useState<Tried | null>(null);
  return <TriedContext.Provider value={{ tried, setTried }}>{children}</TriedContext.Provider>;
}

/**
 * "Try it": runs the command on the repository shown as it is (or opens its file or page),
 * asking first for the values it asks for. What it prints shows under it.
 */
function TryIt({
  command,
  shown,
  tryIt,
  onStop,
}: {
  command: CustomCommand;
  shown: Shown;
  tryIt: CommandSetupProps["tryIt"];
  onStop: (run: number) => void;
}) {
  const { repository } = shown;
  const { asks } = placeholdersOf(command);
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState<Record<string, string>>({});
  const [outcome, setOutcome] = useTried();
  const runs = useCustomRuns();
  const running = outcome && "run" in outcome ? runs.runs.find((run) => run.id === outcome.run && run.status === "running") : undefined;
  const go = async () => {
    if (!repository) return;
    if (asks.length > 0 && !asking) {
      setAsking(true);
      return;
    }
    setOutcome({
      outcome: await tryIt(finished(command), repository, asked),
      branch: repository.headBranch,
      named: triedIn(shown),
    });
  };
  if (running) {
    return (
      <Button kind="outline" size="small" className="setup-try" onClick={() => onStop(running.id)}>
        {t("commandSetup.stop")}
      </Button>
    );
  }
  return (
    <span className="setup-try-group">
      {asking &&
        asks.map((label, index) => (
          <input
            key={label}
            className="text-input setup-ask"
            placeholder={label}
            aria-label={label}
            value={asked[label] ?? ""}
            autoFocus={index === 0}
            onChange={(event) => setAsked((now) => ({ ...now, [label]: event.target.value }))}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                void go();
              }
            }}
          />
        ))}
      <Button
        kind="outline"
        size="small"
        className="setup-try"
        disabled={!repository || !command.program.trim()}
        title={repository ? undefined : t("commandSetup.openARepositoryToTryIt")}
        onClick={() => void go()}
      >
        <PlayIcon size={12} />
        {t("commandSetup.tryIt")}
      </Button>
    </span>
  );
}

/** The last try's outcome on this screen, a way to set it, and where it was tried. */
function useTried(): [TryOutcome | null, (tried: Tried) => void, Pick<Tried, "branch" | "named">] {
  const scope = useContext(TriedContext);
  return [scope?.tried?.outcome ?? null, scope?.setTried ?? (() => {}), { branch: scope?.tried?.branch ?? null, named: scope?.tried?.named ?? null }];
}

/** "Trying it on main…", "Trying it in studio, on main…". */
function tryingLabel({ branch, named }: Pick<Tried, "branch" | "named">): string {
  if (named) return branch ? t("commandSetup.tryingItInRepositoryOnBranch", { repository: named, branch }) : t("commandSetup.tryingItInRepository", { repository: named });
  return branch ? t("commandSetup.tryingItOnBranch", { branch }) : t("commandSetup.tryingIt");
}

/** What the last try printed, or what it opened, or why it couldn't. */
function TryOutput() {
  const [outcome, , where] = useTried();
  const runs = useCustomRuns();
  const output = useRef<HTMLPreElement>(null);
  const run = outcome && "run" in outcome ? runs.runs.find((one) => one.id === outcome.run) : undefined;
  // The newest lines in sight as they come.
  useLayoutEffect(() => {
    const element = output.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [run?.output]);
  if (!outcome) return null;
  if ("error" in outcome) {
    return (
      <div className="setup-warning" role="alert">
        <WarningIcon size={14} />
        <span>{outcome.error}</span>
      </div>
    );
  }
  if ("opened" in outcome) {
    return (
      <div className="setup-opened" role="status">
        <CheckIcon size={14} />
        <span>
          {t("commandSetup.openedName", {
            name: /^https?:/i.test(outcome.opened) ? outcome.opened : folderName(outcome.opened),
          })}
        </span>
      </div>
    );
  }
  if (!run) return null;
  const status =
    run.status === "running"
      ? tryingLabel(where)
      : run.status === "done"
        ? t("commandSetup.itWorked")
        : run.status === "stopped"
          ? t("commandSetup.stopped")
          : run.code !== null
            ? t("commandSetup.itFailedWithExitCode", { code: String(run.code) })
            : t("commandSetup.itCouldntStart");
  return (
    <div className={`setup-output ${run.status}`}>
      <div className="setup-output-head" role="status">
        {run.status === "done" ? <CheckIcon size={13} /> : run.status === "running" ? <PlayIcon size={12} /> : <WarningIcon size={13} />}
        <span>{status}</span>
      </div>
      <pre ref={output} tabIndex={0} aria-label={t("commandSetup.whatItPrinted")}>
        {run.output || (run.status === "running" ? "" : t("commandSetup.itPrintedNothing"))}
      </pre>
    </div>
  );
}

// ---- Step 3: where you start it ----

const PLACE_TEXT: Record<CommandPlace, { name: () => string; hint: () => ReactNode }> = {
  palette: {
    name: () => t("customCommandDialog.theCommandPalette"),
    hint: () =>
      t("commandSetup.pressShortcutAndTypeItsName", {
        shortcut: shortcutLabel("CmdOrCtrl+K"),
      }),
  },
  open: {
    name: () => t("commandSetup.theToolbarsOpenMenu"),
    hint: () =>
      t("commandSetup.nextToShowIn", {
        showIn: isMac ? t("common.showInFinder") : t("common.showInExplorer"),
      }),
  },
  commit: {
    name: () => t("commandSetup.aCommitsMenu"),
    hint: () =>
      tx("commandSetup.fillsInShaWithTheCommit", {
        sha: <code>{"{sha}"}</code>,
      }),
  },
  branch: {
    name: () => t("commandSetup.aBranchsMenu"),
    hint: () =>
      tx("commandSetup.fillsInBranchWithTheBranch", {
        branch: <code>{"{branch}"}</code>,
      }),
  },
};

/** The name a picture shows the command by, before it has one. */
function shownName(command: CustomCommand): string {
  return command.name.trim() || suggestedName(command) || t("customCommands.customCommand");
}

function PlacesStep({ command, change, site }: { command: CustomCommand; change: (part: Partial<CustomCommand>) => void; site: string }) {
  const toggle = (place: CommandPlace, on: boolean) =>
    change({
      places: PLACES.filter((each) => (each === place ? on : command.places.includes(each))),
    });
  const hint = command.kind === "run" ? t("commandSetup.pickOneOrMoreItAlways") : t("commandSetup.pickOneOrMore");
  return (
    <>
      <Question title={t("commandSetup.whereDoYouWantToStart")} hint={hint} focus />
      <div className="setup-places" role="group" aria-label={t("commandSetup.whereDoYouWantToStart")}>
        {PLACES.map((place) => {
          const on = command.places.includes(place);
          return (
            <label key={place} className={`setup-place${on ? " picked" : ""}`}>
              <PlacePicture place={place} name={shownName(command)} kind={command.kind} direct={command.direct} site={site} />
              <span className="setup-place-text">
                <input type="checkbox" checked={on} onChange={(event) => toggle(place, event.target.checked)} />
                <span>
                  <span className="setup-place-name">{PLACE_TEXT[place].name()}</span>
                  <span className="setup-place-hint">{PLACE_TEXT[place].hint()}</span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {inAMenu(command) && (
        <label className="checkbox setup-direct">
          <input type="checkbox" checked={command.direct} onChange={(event) => change({ direct: event.target.checked })} />
          {t("customCommandDialog.putItInTheMenuItself")}
        </label>
      )}
    </>
  );
}

// ---- Step 4: its name, and how it runs ----

function NameStep({
  command,
  change,
  repository,
  known,
  opensAWindow,
  onEnter,
}: {
  command: CustomCommand;
  change: (part: Partial<CustomCommand>) => void;
  repository: CommandRepository | null;
  known: KnownRepository[];
  /** Its program opens a window of its own. */
  opensAWindow: boolean;
  onEnter: () => void;
}) {
  return (
    <>
      <Question title={t("commandSetup.whatShouldItBeCalled")} hint={t("commandSetup.itsTheNameYoullSee")} />
      <input
        className="text-input setup-name"
        value={command.name}
        aria-label={t("customCommandDialog.name")}
        onChange={(event) => change({ name: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onEnter();
          }
        }}
        autoFocus
        spellCheck={false}
      />
      <div className="setup-options">
        <div className="settings-row">
          <div className="settings-label">
            <span>{t("customCommandDialog.repositories")}</span>
            <span className="settings-hint">{t("commandSetup.whereItsOffered")}</span>
          </div>
          <div className="settings-control">
            <RepositoryChips chosen={command.repositories} here={repository?.path ?? null} known={known} onChange={(repositories) => change({ repositories })} />
          </div>
        </div>
        {command.kind === "run" && <RunModeCards command={command} opensAWindow={opensAWindow} change={change} />}
        <label className="settings-row setup-ask-row">
          <span className="settings-label">
            <span>{command.kind === "run" ? t("customCommandDialog.askBeforeItRuns") : t("commandSetup.askBeforeItOpens")}</span>
            <span className="settings-hint">{command.kind === "run" ? t("commandSetup.showsWhatItWillRun") : t("commandSetup.showsWhatItWillOpen")}</span>
          </span>
          <span className="settings-control">
            <input type="checkbox" checked={command.confirm} onChange={(event) => change({ confirm: event.target.checked })} />
          </span>
        </label>
      </div>
    </>
  );
}

const RUN_MODE_TEXT: Record<RunMode, { name: () => string; what: () => string; icon: ReactNode }> = {
  output: {
    name: () => t("commandSetup.showItsOutput"),
    what: () => t("commandSetup.theActivityPanelOpensAndShows"),
    icon: <ActivityIcon size={20} />,
  },
  background: {
    name: () => t("commandSetup.runInTheBackground"),
    what: () => t("commandSetup.nothingOpensAMessageSays"),
    icon: <ClockIcon size={20} />,
  },
  app: {
    name: () => t("commandSetup.anAppThatStaysOpen"),
    what: () => t("commandSetup.forProgramsWithAWindow"),
    icon: <WindowIcon size={20} />,
  },
};

/**
 * How a program runs, one of three cards: its output shown, in the background, or an app that
 * stays open, which is picked for it when its program opens a window of its own (and says so).
 */
function RunModeCards({ command, opensAWindow, change }: { command: CustomCommand; opensAWindow: boolean; change: (part: Partial<CustomCommand>) => void }) {
  const mode = runMode(command, opensAWindow);
  const label = useId();
  const pick = (each: RunMode) => change(withRunMode(each, opensAWindow));
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const group = event.currentTarget;
    pick(RUN_MODES[(RUN_MODES.indexOf(mode) + step + RUN_MODES.length) % RUN_MODES.length]);
    window.requestAnimationFrame(() => group.querySelector<HTMLElement>("[aria-checked=true]")?.focus());
  };
  return (
    <div className="setup-run-modes">
      <span className="setup-run-modes-label" id={label}>
        {t("customCommandDialog.whenItRuns")}
      </span>
      <div className="setup-cards" role="radiogroup" aria-labelledby={label} onKeyDown={move}>
        {RUN_MODES.map((each) => (
          <button key={each} type="button" role="radio" aria-checked={each === mode} tabIndex={each === mode ? 0 : -1} className={`setup-card${each === mode ? " picked" : ""}`} onClick={() => pick(each)}>
            <span className="setup-card-icon">{RUN_MODE_TEXT[each].icon}</span>
            <span className="setup-card-text">
              <span className="setup-card-name">
                {RUN_MODE_TEXT[each].name()}
                {each === "app" && pickedForYou(command, opensAWindow) && (
                  <span className="setup-picked-for-you">
                    <span className="chip-text">{t("commandSetup.pickedForYou")}</span>
                  </span>
                )}
              </span>
              <span className="setup-card-what">{RUN_MODE_TEXT[each].what()}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** A repository Tributary knows: a recent or pinned one. */
export interface KnownRepository {
  path: string;
  name: string;
}

/**
 * The repositories a command is kept to, each a chip with × to take it out, and Add with the
 * others Tributary knows (the open one first), found by typing, or another folder. None
 * chosen: every repository.
 */
export function RepositoryChips({ chosen, here, known, onChange }: { chosen: string[]; here: string | null; known: KnownRepository[]; onChange: (repositories: string[]) => void }) {
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const nameOf = (path: string) => known.find((repo) => samePath(repo.path, path))?.name ?? folderName(path);
  const add = (path: string) => {
    if (!chosen.some((one) => samePath(one, path))) onChange([...chosen, path]);
  };
  return (
    <div className="setup-repos">
      {chosen.length === 0 && <span className="setup-repos-every">{t("customCommandDialog.everyRepository")}</span>}
      {chosen.map((path) => (
        <span key={path} className="setup-repo-chip" title={path}>
          <span className="chip-text">{nameOf(path)}</span>
          <button
            type="button"
            aria-label={t("commandSetup.takeOutName", { name: nameOf(path) })}
            onClick={() => {
              onChange(chosen.filter((one) => one !== path));
              addButton.current?.focus();
            }}
          >
            <CloseIcon size={11} />
          </button>
        </span>
      ))}
      <span className="setup-repo-add">
        <Button
          kind="outline"
          size="small"
          ref={addButton}
          aria-label={t("commandSetup.addARepository")}
          aria-haspopup="dialog"
          aria-expanded={adding}
          className={adding ? "open" : undefined}
          // While the list is open, its box keeps the focus, so this closes it rather than opening it again.
          onMouseDown={(event) => adding && event.preventDefault()}
          onClick={() => setAdding(!adding)}
        >
          <PlusIcon size={12} />
          {t("commandSetup.add")}
        </Button>
        {adding && (
          <RepositoryPicker
            others={[...(here ? [{ path: here, name: nameOf(here) }] : []), ...known].filter(
              (repo, index, all) => !chosen.some((one) => samePath(one, repo.path)) && all.findIndex((other) => samePath(other.path, repo.path)) === index,
            )}
            here={here}
            some={chosen.length > 0}
            onPick={(path) => {
              add(path);
              setAdding(false);
              addButton.current?.focus();
            }}
            onEvery={() => {
              onChange([]);
              setAdding(false);
              addButton.current?.focus();
            }}
            onClose={(focus) => {
              setAdding(false);
              if (focus) addButton.current?.focus();
            }}
          />
        )}
      </span>
    </div>
  );
}

/** The repositories to add, found by typing their name or folder; another folder; or every repository. */
function RepositoryPicker({
  others,
  here,
  some,
  onPick,
  onEvery,
  onClose,
}: {
  others: KnownRepository[];
  here: string | null;
  /** Some are chosen: "Every repository" takes them out. */
  some: boolean;
  onPick: (path: string) => void;
  onEvery: () => void;
  onClose: (focus: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const id = useId();
  const words = query.trim().toLowerCase();
  const matches = others.filter((repo) => !words || repo.name.toLowerCase().includes(words) || repo.path.toLowerCase().includes(words));
  const another = async () => {
    const picked = await open({ title: t("commandSetup.chooseARepositorysFolder"), directory: true, multiple: false });
    if (typeof picked === "string") onPick(picked);
    else onClose(true);
  };
  return (
    <div
      className="context-menu setup-repo-picker"
      role="dialog"
      aria-label={t("commandSetup.addARepository")}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) onClose(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // Only the list closes, not the page.
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        }
      }}
    >
      <div className="setup-repo-find">
        <SearchIcon size={13} />
        <input
          className="text-input"
          value={query}
          placeholder={t("commandSetup.findARepository")}
          aria-label={t("commandSetup.findARepository")}
          role="combobox"
          aria-expanded="true"
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={matches[active] ? `${id}-${active}` : undefined}
          spellCheck={false}
          autoFocus
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (matches.length > 0) setActive((now) => (now + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (matches[active]) onPick(matches[active].path);
            }
          }}
        />
      </div>
      <div className="setup-repo-options" id={id} role="listbox" aria-label={t("commandSetup.repositoriesTributaryKnows")}>
        {matches.map((repo, index) => (
          <div
            key={repo.path}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === active}
            className={`menu-item${index === active ? " open" : ""}`}
            // The box keeps the focus.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => onPick(repo.path)}
          >
            <span className="menu-label">{repo.name}</span>
            {here && samePath(here, repo.path) ? <span className="menu-detail here">{t("commandSetup.openNow")}</span> : <span className="menu-detail">{repo.path}</span>}
          </div>
        ))}
        {matches.length === 0 && <div className="setup-repo-none">{words ? t("commandSetup.noRepositoryIsCalledThat") : t("commandSetup.noOtherRepositories")}</div>}
      </div>
      <div className="menu-separator" />
      {/* (These keep the focus in the box, as a click on a button doesn't focus it in every webview.) */}
      <button type="button" className="menu-item" onMouseDown={(event) => event.preventDefault()} onClick={() => void another()}>
        <span className="menu-label">{t("commandSetup.anotherFolder")}</span>
      </button>
      {some && (
        <button type="button" className="menu-item" onMouseDown={(event) => event.preventDefault()} onClick={onEvery}>
          <span className="menu-label">{t("customCommandDialog.everyRepository")}</span>
        </button>
      )}
    </div>
  );
}

// ---- A new command, step by step ----

function NewCommand(props: CommandSetupProps) {
  const { edit, others, repository, known = [], site, onSave, onBack, tryIt, onStop } = props;
  const [command, setCommand] = useState(edit.command);
  const [at, setAt] = useState(0);
  const [reached, setReached] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const step = STEPS[at];
  const shown = useShown(props, command);
  const change = (part: Partial<CustomCommand>) => {
    setCommand((now) => ({ ...now, ...part }));
    setProblem(null);
  };
  const go = (to: number) => {
    setAt(to);
    setReached((now) => Math.max(now, to));
    setProblem(null);
    top.current?.closest(".settings-panel")?.scrollTo?.({ top: 0 });
  };
  const next = () => {
    const found = stepProblem(command, step, others);
    if (found) {
      setProblem(found);
      return;
    }
    if (at === STEPS.length - 1) {
      onSave(finished(command));
      return;
    }
    // Its name, ready to keep or change, for one that opens something.
    if (STEPS[at + 1] === "name" && !command.name.trim()) change({ name: suggestedName(command) });
    go(at + 1);
  };
  return (
    <div className="setup" ref={top}>
      <div className="setup-top">
        <BackLink label={t("customCommands.customCommands")} onClick={onBack} />
        <ol className="setup-steps" aria-label={t("commandSetup.steps")}>
          {STEPS.map((each, index) => {
            const state = index === at ? "now" : index < at ? "done" : "";
            const label = index === 1 && command.kind !== "run" ? t("commandSetup.whatItOpens") : STEP_LABELS[each]();
            return (
              <li key={each} className={`setup-step ${state}`} aria-current={index === at ? "step" : undefined}>
                {index > 0 && <span className="setup-step-line" aria-hidden="true" />}
                <button type="button" disabled={index > reached || index === at} onClick={() => go(index)}>
                  <i aria-hidden="true">{index < at ? <CheckIcon size={11} /> : <span className="chip-text">{index + 1}</span>}</i>
                  <span className="button-label">{label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <StepScreen key={step} step={step} command={command} change={change} shown={shown} open={repository} known={known} site={site} tryIt={tryIt} onStop={onStop} onEnter={next} />
      <Problem text={problem} />
      <SettingsPageButtons>
        <Button kind="secondary" onClick={onBack}>
          {t("common.cancel")}
        </Button>
        <span className="spacer" />
        {at > 0 && (
          <Button kind="secondary" onClick={() => go(at - 1)}>
            {t("common.back")}
          </Button>
        )}
        <Button kind="primary" onClick={next}>
          {at === STEPS.length - 1 ? t("common.save") : t("commandSetup.next")}
        </Button>
      </SettingsPageButtons>
    </div>
  );
}

// ---- A saved command: its summary, and changing one part ----

function Part({ title, onChange, children }: { title: string; onChange: () => void; children: ReactNode }) {
  return (
    <section className="setup-part" aria-label={title}>
      <div className="setup-part-head">
        <h4>{title}</h4>
        <Button kind="outline" size="small" onClick={onChange} aria-label={t("commandSetup.changeTitle", { title })}>
          {t("commandSetup.change")}
        </Button>
      </div>
      {children}
    </section>
  );
}

function CommandSummary(props: CommandSetupProps) {
  const { edit, site, onStep, onBack, onRemove, tryIt, onStop } = props;
  const { command } = edit;
  const close = useCloseSettings();
  const shown = useShown(props, command);
  const opensAWindow = useOpensAWindow(command, shown);
  const places = PLACES.filter((place) => command.places.includes(place));
  return (
    <TryScope>
      <div className="setup">
        <div className="setup-top">
          <BackLink label={t("customCommands.customCommands")} onClick={onBack} />
        </div>
        <div className="setup-title">
          <h3 tabIndex={-1} ref={(heading) => heading?.focus({ preventScroll: true })}>
            {command.name}
          </h3>
          <TryIt command={command} shown={shown} tryIt={tryIt} onStop={onStop} />
        </div>
        <p className="setup-about">{describeCommand(command, opensAWindow)}</p>
        <TryOutput />
        <Part title={t("commandSetup.whatItDoes")} onChange={() => onStep("kind")}>
          <KindCard kind={command.kind} />
        </Part>
        <Part title={command.kind === "run" ? t("commandSetup.whatItRuns") : t("commandSetup.whatItOpens")} onChange={() => onStep("what")}>
          {shown.named && <p className="setup-shown-in">{shownIn(shown.named, shown.sample?.branch ?? null)}</p>}
          <CommandPreview command={command} sample={shown.sample} />
        </Part>
        <Part title={t("commandSetup.whereYouStartIt")} onChange={() => onStep("places")}>
          {places.length === 0 ? (
            <p className="setup-about">{t("customCommandDialog.itIsntInAnyMenu")}</p>
          ) : (
            <div className="setup-places small">
              {places.map((place) => (
                <div key={place} className="setup-place">
                  <PlacePicture place={place} name={command.name} kind={command.kind} direct={command.direct} site={site} />
                  <span className="setup-place-text">
                    <span className="setup-place-name">{PLACE_TEXT[place].name()}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Part>
        <Part title={t("commandSetup.nameAndOptions")} onChange={() => onStep("name")}>
          <div className="setup-name-line">
            <span>{command.name}</span>
            <span className="setup-about">{optionWords(command, opensAWindow).join(" · ")}</span>
          </div>
        </Part>
        <div className="setup-remove">
          <Button kind="danger" onClick={onRemove}>
            {t("commandSetup.removeThisCommand")}
          </Button>
        </div>
        <SettingsPageButtons>
          <span className="spacer" />
          <Button kind="secondary" onClick={close}>
            {t("common.done")}
          </Button>
        </SettingsPageButtons>
      </div>
    </TryScope>
  );
}

function ChangePart(props: CommandSetupProps & { step: CommandStep }) {
  const { edit, others, repository, known = [], site, onSave, onStep, tryIt, onStop, step: first } = props;
  const [command, setCommand] = useState(edit.command);
  // Doing something else (a file, not a program) needs what it opens too: its next screen.
  const [step, setStep] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = useShown(props, command);
  const kindChanged = command.kind !== edit.command.kind;
  const change = (part: Partial<CustomCommand>) => {
    setCommand((now) => ({ ...now, ...part }));
    setProblem(null);
  };
  const save = () => {
    const found = stepProblem(command, step, others);
    if (found) {
      setProblem(found);
      return;
    }
    if (step === "kind" && kindChanged) {
      // What it runs, or opens, as the other kind.
      if (command.kind === "run" || edit.command.kind === "run") change({ program: "", args: [] });
      setStep("what");
      return;
    }
    // Anything else the change left unready (a name taken since, say).
    const other = STEPS.map((each) => stepProblem(command, each, others)).find(Boolean);
    if (other) {
      setProblem(other);
      return;
    }
    onSave(finished(command));
  };
  return (
    <div className="setup">
      <div className="setup-top">
        <BackLink label={edit.command.name} onClick={() => onStep(null)} />
      </div>
      <StepScreen key={step} step={step} command={command} change={change} shown={shown} open={repository} known={known} site={site} tryIt={tryIt} onStop={onStop} onEnter={save} />
      <Problem text={problem} />
      <SettingsPageButtons>
        <span className="spacer" />
        <Button kind="secondary" onClick={() => onStep(null)}>
          {t("common.cancel")}
        </Button>
        {step !== first && (
          <Button kind="secondary" onClick={() => setStep(first)}>
            {t("common.back")}
          </Button>
        )}
        <Button kind="primary" onClick={save}>
          {step === "kind" && kindChanged ? t("commandSetup.next") : t("common.save")}
        </Button>
      </SettingsPageButtons>
    </div>
  );
}
