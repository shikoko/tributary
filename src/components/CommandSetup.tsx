// Setting up a custom command, on a page of its own in Settings: a new one step by step (what
// it does, what it runs, where it's started, its name), and a saved one as a summary of those
// same parts, each opening its step's own screen to change it.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { CommandEdit, TryOutcome } from "../app/useCustomCommands";
import { shortcutLabel } from "../app/appCommand";
import { braceAt, complete, insertValue, offersFor, token } from "../lib/commandSetup";
import {
  PLACES,
  STEPS,
  describeCommand,
  fillParts,
  folderName,
  fromLine,
  inAMenu,
  joinLine,
  openQuote,
  optionWords,
  placeholdersOf,
  programParts,
  programPlace,
  renamePlaceholder,
  samePath,
  stepProblem,
  suggestPlaceholder,
  suggestedName,
  valuesFor,
  type CommandKind,
  type CommandPlace,
  type CommandRepository,
  type CommandStep,
  type CommandValues,
  type CustomCommand,
  type FilledPart,
  type Placeholder,
} from "../lib/customCommands";
import { useCustomRuns } from "../lib/customRuns";
import { relativeTo } from "../lib/paths";
import { isMac } from "../lib/platform";
import { CheckIcon, ChevronLeftIcon, FolderIcon, PlayIcon, WarningIcon } from "./Icons";
import { KindIcon, PlacePicture } from "./PlacePicture";
import { SettingsPageButtons, useCloseSettings } from "./SettingsDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

export interface CommandSetupProps {
  edit: CommandEdit;
  /** The commands saved (no two can have the same name). */
  others: CustomCommand[];
  /** The open repository, to show what a command would do there and to try it; null with none open. */
  repository: CommandRepository | null;
  /** Its remotes' addresses, by name, as far as they're known. */
  addresses: Record<string, string>;
  /** Read them (again), to show {remote} as it is. */
  readAddresses?: (path: string) => Promise<Record<string, string>>;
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
  const [addresses, setAddresses] = useState(props.addresses);
  const { readAddresses } = props;
  const path = props.repository?.path ?? null;
  useEffect(() => {
    if (path && readAddresses) void readAddresses(path).then(setAddresses, () => {});
  }, [path, readAddresses]);
  const shown = { ...props, addresses };
  if (props.edit.isNew) return <NewCommand {...shown} />;
  if (props.edit.step === null) return <CommandSummary {...shown} />;
  return <ChangePart {...shown} step={props.edit.step} />;
}

/** The values a command fills in on the open repository as it is (its checked-out branch), or none. */
function sampleOf(repository: CommandRepository | null, addresses: Record<string, string>): CommandValues | null {
  return repository ? valuesFor(repository, { kind: "head" }, addresses) : null;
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
  sample,
  repository,
  site,
  tryIt,
  onStop,
  onEnter,
}: {
  step: CommandStep;
  command: CustomCommand;
  change: (part: Partial<CustomCommand>) => void;
  sample: CommandValues | null;
  repository: CommandRepository | null;
  site: string;
  tryIt: CommandSetupProps["tryIt"];
  onStop: (run: number) => void;
  /** Enter in a field: on to the next step, or save. */
  onEnter: () => void;
}) {
  if (step === "kind") return <KindStep kind={command.kind} onPick={(kind) => change({ kind })} />;
  if (step === "what") return <WhatStep command={command} change={change} sample={sample} repository={repository} tryIt={tryIt} onStop={onStop} onEnter={onEnter} />;
  if (step === "places") return <PlacesStep command={command} change={change} site={site} />;
  return <NameStep command={command} change={change} repository={repository} onEnter={onEnter} />;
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
    about: (name) => tx("commandSetup.nameIsTheRepositorysFolder", { name }),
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
  return (
    <>
      {VALUE_TEXT[name].about(shown)}
      {here && <> {tx("commandSetup.hereItsValue", { value: <code>{here}</code> })}</>}
    </>
  );
}

/** Values Tributary doesn't know, each with the one that was most likely meant; a quote that isn't closed. */
function Mistakes({ command, typed, onRename }: { command: CustomCommand; typed: string; onRename: (from: string, to: Placeholder) => void }) {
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

/** The values a preview fills in: the open repository's, or (with none open) the placeholders as they are. */
function previewValues(sample: CommandValues | null): CommandValues {
  return (
    sample ?? {
      sha: null,
      branch: null,
      remote: null,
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

/** What a command runs or opens, with the open repository's values: the program, then its arguments; or the file, or the page. */
export function CommandPreview({ command, sample }: { command: CustomCommand; sample: CommandValues | null }) {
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
        {command.args.length > 0 && (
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

/** "On main, it runs:", or "It opens:". */
function previewLabel(kind: CommandKind, sample: CommandValues | null): string {
  if (kind === "run") return sample?.branch ? t("customCommandDialog.onBranchItRuns", { branch: sample.branch }) : t("customCommandDialog.itRuns");
  return sample?.branch ? t("commandSetup.onBranchItOpens", { branch: sample.branch }) : t("commandSetup.itOpens");
}

/** The repository's folder, in a path picked from it, as `{folder}`-free relative path; or the whole path. */
function pickedPath(picked: string, repository: CommandRepository | null, prefix: string): string {
  const inside = repository ? relativeTo(repository.path, picked) : null;
  return inside ? `${prefix}${inside}` : picked;
}

function WhatStep({
  command,
  change,
  sample,
  repository,
  tryIt,
  onStop,
  onEnter,
}: {
  command: CustomCommand;
  change: (part: Partial<CustomCommand>) => void;
  sample: CommandValues | null;
  repository: CommandRepository | null;
  tryIt: CommandSetupProps["tryIt"];
  onStop: (run: number) => void;
  onEnter: () => void;
}) {
  // The line as typed (its quotes and spaces kept while it's typed), read into the program and its arguments.
  const [line, setLine] = useState(() => (command.kind === "run" && command.program ? joinLine([command.program, ...command.args]) : command.program));
  const typed = (text: string) => {
    setLine(text);
    change(command.kind === "run" ? fromLine(text) : { program: text, args: [] });
  };
  const rename = (from: string, to: Placeholder) => typed(renamePlaceholder(line, from, to));

  const choose = async () => {
    const picked = await open({
      title: command.kind === "run" ? t("customCommandDialog.chooseTheProgram") : t("commandSetup.chooseTheFile"),
      multiple: false,
      directory: false,
      defaultPath: repository?.path,
    });
    if (typeof picked !== "string") return;
    if (command.kind === "run") {
      // A script in the open repository: by its place in it, so it works in every copy of it.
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
        onEnter={onEnter}
        boxRef={(box) => {
          if (box && !box.dataset.focused) {
            box.dataset.focused = "yes";
            box.focus({ preventScroll: true });
          }
        }}
      />
      <Mistakes command={command} typed={command.kind === "run" ? line : ""} onRename={rename} />
      {command.program.trim() && (
        <TryScope>
          <div className="setup-result">
            <div className="setup-result-head">
              <span>{previewLabel(command.kind, sample)}</span>
              <TryIt command={command} repository={repository} tryIt={tryIt} onStop={onStop} />
            </div>
            <CommandPreview command={command} sample={sample} />
            <TryOutput />
          </div>
        </TryScope>
      )}
    </>
  );
}

// ---- Trying it ----

/** How the last try went (and on which branch), shared by the button and the output under it. */
interface Tried {
  outcome: TryOutcome;
  branch: string | null;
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
 * "Try it": runs the command on the open repository as it is (or opens its file or page),
 * asking first for the values it asks for. What it prints shows under it.
 */
function TryIt({
  command,
  repository,
  tryIt,
  onStop,
}: {
  command: CustomCommand;
  repository: CommandRepository | null;
  tryIt: CommandSetupProps["tryIt"];
  onStop: (run: number) => void;
}) {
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

/** The last try's outcome on this screen, and a way to set it. */
function useTried(): [TryOutcome | null, (tried: Tried) => void, string | null] {
  const scope = useContext(TriedContext);
  return [scope?.tried?.outcome ?? null, scope?.setTried ?? (() => {}), scope?.tried?.branch ?? null];
}

/** What the last try printed, or what it opened, or why it couldn't. */
function TryOutput() {
  const [outcome, , branch] = useTried();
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
      ? branch
        ? t("commandSetup.tryingItOnBranch", { branch })
        : t("commandSetup.tryingIt")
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
  onEnter,
}: {
  command: CustomCommand;
  change: (part: Partial<CustomCommand>) => void;
  repository: CommandRepository | null;
  onEnter: () => void;
}) {
  // The repositories it can be kept to: the open one, and the one it's kept to now.
  const repositories = [command.repository, repository?.path]
    .filter((path): path is string => Boolean(path))
    .filter((path, index, all) => all.findIndex((other) => samePath(other, path)) === index);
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
            <select
              className="settings-select"
              aria-label={t("customCommandDialog.repositories")}
              value={command.repository ?? ""}
              onChange={(event) => change({ repository: event.target.value || null })}
            >
              {repositories.map((path) => (
                <option key={path} value={path}>
                  {t("customCommandDialog.onlyRepository", {
                    repository: folderName(path),
                  })}
                </option>
              ))}
              <option value="">{t("customCommandDialog.everyRepository")}</option>
            </select>
          </div>
        </div>
        {command.kind === "run" && (
          <div className="settings-row">
            <div className="settings-label">
              <span>{t("customCommandDialog.whenItRuns")}</span>
            </div>
            <div className="settings-control">
              <select
                className="settings-select"
                aria-label={t("customCommandDialog.whenItRuns")}
                value={command.quiet ? "quiet" : "shown"}
                onChange={(event) => change({ quiet: event.target.value === "quiet" })}
              >
                <option value="shown">{t("customCommandDialog.showWhatItPrints")}</option>
                <option value="quiet">{t("customCommandDialog.runQuietlyTellMeWhen")}</option>
              </select>
            </div>
          </div>
        )}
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

// ---- A new command, step by step ----

function NewCommand({ edit, others, repository, addresses, site, onSave, onBack, tryIt, onStop }: CommandSetupProps) {
  const [command, setCommand] = useState(edit.command);
  const [at, setAt] = useState(0);
  const [reached, setReached] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const step = STEPS[at];
  const sample = sampleOf(repository, addresses);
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
      <StepScreen key={step} step={step} command={command} change={change} sample={sample} repository={repository} site={site} tryIt={tryIt} onStop={onStop} onEnter={next} />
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

function CommandSummary({ edit, repository, addresses, site, onStep, onBack, onRemove, tryIt, onStop }: CommandSetupProps) {
  const { command } = edit;
  const close = useCloseSettings();
  const sample = sampleOf(repository, addresses);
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
          <TryIt command={command} repository={repository} tryIt={tryIt} onStop={onStop} />
        </div>
        <p className="setup-about">{describeCommand(command)}</p>
        <TryOutput />
        <Part title={t("commandSetup.whatItDoes")} onChange={() => onStep("kind")}>
          <KindCard kind={command.kind} />
        </Part>
        <Part title={command.kind === "run" ? t("commandSetup.whatItRuns") : t("commandSetup.whatItOpens")} onChange={() => onStep("what")}>
          <CommandPreview command={command} sample={sample} />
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
            <span className="setup-about">{optionWords(command).join(" · ")}</span>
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

function ChangePart({ edit, others, repository, addresses, site, onSave, onStep, tryIt, onStop, step: first }: CommandSetupProps & { step: CommandStep }) {
  const [command, setCommand] = useState(edit.command);
  // Doing something else (a file, not a program) needs what it opens too: its next screen.
  const [step, setStep] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const sample = sampleOf(repository, addresses);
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
      <StepScreen key={step} step={step} command={command} change={change} sample={sample} repository={repository} site={site} tryIt={tryIt} onStop={onStop} onEnter={save} />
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
