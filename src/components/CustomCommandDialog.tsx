import { useLayoutEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  argsFromLines,
  commandProblem,
  folderName,
  inAMenu,
  placeholdersOf,
  previewLine,
  samePath,
  type CommandPlace,
  type CommandValues,
  type CustomCommand,
} from "../lib/customCommands";
import { relativeTo } from "../lib/paths";
import { Dialog } from "./Dialog";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { t } from "../i18n";

interface Props {
  /** The command to change, or a new one. */
  command: CustomCommand;
  isNew: boolean;
  /** Your other commands (no two can have the same name). */
  others: CustomCommand[];
  /** The open repository's values, to show what the command would run there; null with none open. */
  sample: CommandValues | null;
  onSave: (command: CustomCommand) => void;
  onRemove?: () => void;
  onCancel: () => void;
}

/** The values the "Add:" buttons put in the arguments, with what each one is. */
const INSERTS: { text: string; label: () => string; hint: () => string }[] = [
  { text: "{sha}", label: () => t("customCommandDialog.sha"), hint: () => t("customCommandDialog.theCommitsFullShaThe") },
  { text: "{branch}", label: () => t("customCommandDialog.branch"), hint: () => t("customCommandDialog.theBranchsNameTheOne") },
  { text: "{remote}", label: () => t("customCommandDialog.remoteAddress"), hint: () => t("customCommandDialog.theAddressOfTheBranchs") },
  { text: "{folder}", label: () => t("customCommandDialog.folder"), hint: () => t("customCommandDialog.theRepositorysFolderOnThis") },
  { text: "{repository}", label: () => t("customCommandDialog.repositoryName"), hint: () => t("customCommandDialog.theNameOfTheRepositorys") },
];

/** An example of a program, the same in every language. */
const EXAMPLE_PROGRAM = "./tools/deploy.sh";

const PLACES: { place: CommandPlace; label: () => string }[] = [
  { place: "commit", label: () => t("customCommandDialog.theCommitMenu") },
  { place: "branch", label: () => t("customCommandDialog.theBranchMenu") },
  { place: "palette", label: () => t("customCommandDialog.theCommandPalette") },
];

/**
 * `text` put in `value` in place of `start`…`end`: on a line of its own after an argument,
 * or as part of one that ends in something a value goes on from, like "--branch=".
 */
export function insertAt(value: string, start: number, end: number, text: string): { value: string; select: [number, number] } {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = value.indexOf("\n", end) === -1 ? value.length : value.indexOf("\n", end);
  const before = value.slice(lineStart, start);
  const after = value.slice(end, lineEnd);
  // At the end of a line with something on it: a new line, as each argument has its own,
  // unless the line ends in something a value goes on from, like "--branch=" or "v".
  const own = before.trim() !== "" && after.trim() === "" && !/[=:/@.,_-]$/.test(before) && !/^[a-z]$/i.test(before.trim());
  const inserted = own ? `\n${text}` : text;
  const next = value.slice(0, start) + inserted + value.slice(end);
  const at = start + inserted.length;
  return { value: next, select: [at, at] };
}

/**
 * Making or changing a custom command: its name, the program and its arguments (one on each
 * line, with values filled in), where it's offered, and how it runs.
 */
export function CustomCommandDialog({ command: start, isNew, others, sample, onSave, onRemove, onCancel }: Props) {
  const [command, setCommand] = useState(start);
  const [lines, setLines] = useState(start.args.join("\n"));
  const [problem, setProblem] = useState<string | null>(null);
  const argsBox = useRef<HTMLTextAreaElement>(null);
  const change = (part: Partial<CustomCommand>) => {
    setCommand((now) => ({ ...now, ...part }));
    setProblem(null);
  };
  const current = { ...command, args: argsFromLines(lines) };
  const { unknown } = placeholdersOf(current);
  const values: CommandValues = sample ?? { sha: null, branch: null, remote: null, folder: "{folder}", repository: "{repository}", asked: {} };
  // The repositories it can be kept to: the open one, and the one it's kept to now.
  const repositories = [...new Set([command.repository, start.repository, sample?.folder].filter((path): path is string => Boolean(path)))].filter(
    (path, index, all) => all.findIndex((other) => samePath(other, path)) === index,
  );

  const save = () => {
    const found = commandProblem(current, others);
    if (found) {
      setProblem(found);
      return;
    }
    onSave({ ...current, name: current.name.trim(), program: current.program.trim() });
  };

  // Where the cursor goes once a value is in, back in the box: as soon as it's drawn, so
  // what's typed next goes there.
  const selectNext = useRef<[number, number] | null>(null);
  useLayoutEffect(() => {
    const box = argsBox.current;
    const range = selectNext.current;
    if (!box || !range) return;
    selectNext.current = null;
    box.focus();
    box.setSelectionRange(range[0], range[1]);
  }, [lines]);

  const insert = (text: string, select?: [number, number]) => {
    const box = argsBox.current;
    const from = box?.selectionStart ?? lines.length;
    const to = box?.selectionEnd ?? lines.length;
    const next = insertAt(lines, from, to, text);
    const end = next.select[1];
    // "Ask me…": its label chosen, to type over.
    selectNext.current = select ? [end - text.length + select[0], end - text.length + select[1]] : [end, end];
    setLines(next.value);
    setProblem(null);
  };

  const choose = async () => {
    const picked = await open({ title: t("customCommandDialog.chooseTheProgram"), multiple: false, directory: false, defaultPath: sample?.folder });
    if (typeof picked !== "string") return;
    // A script in the open repository: by its place in it, so it works in every copy of it.
    const inside = sample ? relativeTo(sample.folder, picked) : null;
    change({ program: inside ? `./${inside}` : picked });
  };

  const ask = `{ask:${t("customCommandDialog.value")}}`;
  return (
    <Dialog
      title={isNew ? t("customCommandDialog.newCommand") : t("customCommandDialog.editCommand")}
      className="identity-dialog custom-command-dialog"
      error={problem}
      onCancel={onCancel}
      buttons={
        <>
          {onRemove && (
            <>
              <Button kind="danger" onClick={onRemove}>
                {t("common.remove")}
              </Button>
              <span className="spacer" />
            </>
          )}
          <Button kind="secondary" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button kind="primary" onClick={save}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Field label={t("customCommandDialog.name")}>
          <input
            className="text-input identity-input"
            value={command.name}
            placeholder={t("customCommandDialog.likeDeployToStaging")}
            onChange={(event) => change({ name: event.target.value })}
            autoFocus={isNew}
            spellCheck={false}
          />
        </Field>
        <Field label={t("customCommandDialog.program")} group>
          <span className="custom-program">
            <input
              className="text-input identity-input custom-code"
              value={command.program}
              placeholder={EXAMPLE_PROGRAM}
              aria-label={t("customCommandDialog.program")}
              onChange={(event) => change({ program: event.target.value })}
              spellCheck={false}
              autoCapitalize="off"
            />
            <Button kind="outline" onClick={() => void choose()}>
              {t("customCommandDialog.choose")}
            </Button>
          </span>
          <span className="hint">{t("customCommandDialog.aProgramOnThisComputerOr")}</span>
        </Field>
        <Field label={t("customCommandDialog.argumentsOneOnEachLine")} group>
          <textarea
            ref={argsBox}
            className="text-input custom-args custom-code"
            rows={3}
            value={lines}
            aria-label={t("customCommandDialog.argumentsOneOnEachLine")}
            onChange={(event) => {
              setLines(event.target.value);
              setProblem(null);
            }}
            spellCheck={false}
            autoCapitalize="off"
          />
          <span className="custom-inserts">
            <span className="custom-inserts-label">{t("customCommandDialog.add")}</span>
            {INSERTS.map((each) => (
              <button key={each.text} type="button" className="custom-insert" title={each.hint()} onClick={() => insert(each.text)}>
                <span className="chip-text">{each.label()}</span>
              </button>
            ))}
            <button type="button" className="custom-insert" title={t("customCommandDialog.aValueYouTypeEach")} onClick={() => insert(ask, [5, ask.length - 1])}>
              <span className="chip-text">{t("customCommandDialog.askMe")}</span>
            </button>
          </span>
          {unknown.length > 0 && (
            <span className="hint warning">{t("customCommandDialog.tributaryDoesntFillInPlaceholders", { count: unknown.length, placeholders: unknown.join(", ") })}</span>
          )}
        </Field>
        {current.program.trim() && (
          <div className="custom-group">
            <span className="custom-preview-label">{values.branch ? t("customCommandDialog.onBranchItRuns", { branch: values.branch }) : t("customCommandDialog.itRuns")}</span>
            <pre className="custom-line">{previewLine(current, values)}</pre>
          </div>
        )}
        <div className="custom-group" role="group" aria-label={t("customCommandDialog.showItIn")}>
          <span className="custom-group-title">{t("customCommandDialog.showItIn")}</span>
          <span className="custom-checks">
            {PLACES.map(({ place, label }) => (
              <label key={place} className="checkbox">
                <input
                  type="checkbox"
                  checked={command.places.includes(place)}
                  onChange={(event) => change({ places: PLACES.map((each) => each.place).filter((each) => (each === place ? event.target.checked : command.places.includes(each))) })}
                />
                {label()}
              </label>
            ))}
          </span>
          {command.places.length === 0 && <span className="hint warning">{t("customCommandDialog.itIsntInAnyMenu")}</span>}
          <label className="checkbox">
            <input type="checkbox" checked={command.direct && inAMenu(command)} disabled={!inAMenu(command)} onChange={(event) => change({ direct: event.target.checked })} />
            {t("customCommandDialog.putItInTheMenuItself")}
          </label>
        </div>
        <div className="identity-pair">
          <Field label={t("customCommandDialog.repositories")}>
            <select className="settings-select identity-select" value={command.repository ?? ""} onChange={(event) => change({ repository: event.target.value || null })}>
              {repositories.map((path) => (
                <option key={path} value={path}>
                  {t("customCommandDialog.onlyRepository", { repository: folderName(path) })}
                </option>
              ))}
              <option value="">{t("customCommandDialog.everyRepository")}</option>
            </select>
          </Field>
          <Field label={t("customCommandDialog.whenItRuns")}>
            <select className="settings-select identity-select" value={command.quiet ? "quiet" : "shown"} onChange={(event) => change({ quiet: event.target.value === "quiet" })}>
              <option value="shown">{t("customCommandDialog.showWhatItPrints")}</option>
              <option value="quiet">{t("customCommandDialog.runQuietlyTellMeWhen")}</option>
            </select>
          </Field>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={command.confirm} onChange={(event) => change({ confirm: event.target.checked })} />
          {t("customCommandDialog.askBeforeItRuns")}
        </label>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
