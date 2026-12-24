// A custom command's value box ({repository}, {branch}, a question to ask): what it stands for and the mistakes in it.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { braceAt, complete, folderRunsOn, insertValue, offersFor, token } from "../../lib/commandSetup";
import { openQuote, placeholdersOf, suggestPlaceholder, type CommandValues, type CustomCommand, type FilledPart, type Placeholder } from "../../lib/customCommands";
import { isMac, isWindows } from "../../lib/platform";
import { CheckIcon, WarningIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";

// ---- Step 2: what it runs, or opens ----

/** What each value is, and its name on the buttons that put it in. */
export const VALUE_TEXT: Record<Placeholder | "ask", { label: () => string; about: (name: ReactNode) => ReactNode[] }> = {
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
export function ValueBox({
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
export function Mistakes({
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
export function Filled({ parts }: { parts: FilledPart[] }) {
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

export const MISSING = (name: string) => (name.startsWith("ask:") ? `<${name.slice(4)}>` : `{${name}}`);

/** The values a preview fills in: the repository's, or (for every repository, or several) each one as it's typed. */
export function previewValues(sample: CommandValues | null): CommandValues {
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
