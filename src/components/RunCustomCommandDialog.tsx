import { useState } from "react";
import { placeholdersOf, previewLine, type CommandValues, type CustomCommand } from "../lib/customCommands";
import { Dialog } from "./Dialog";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { t } from "../i18n";

interface Props {
  command: CustomCommand;
  /** What it fills in, from what it was picked on. */
  values: CommandValues;
  /** It came with settings imported from another computer, and hasn't run here yet. */
  imported: boolean;
  /** Run it, with what was typed for each value it asks for; `dontAskAgain`: from now on it runs straight away. */
  onRun: (asked: Record<string, string>, dontAskAgain: boolean) => void;
  onCancel: () => void;
}

/**
 * Before a custom command runs: exactly what will run, and where. It asks for the values the
 * command asks for, and warns about a command that came with imported settings.
 */
export function RunCustomCommandDialog({ command, values, imported, onRun, onCancel }: Props) {
  const { asks } = placeholdersOf(command);
  const [asked, setAsked] = useState<Record<string, string>>(() => Object.fromEntries(asks.map((label) => [label, ""])));
  const [dontAsk, setDontAsk] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const line = previewLine(command, { ...values, asked: Object.fromEntries(Object.entries(asked).filter(([, value]) => value !== "")) });
  const run = () => {
    const empty = asks.find((label) => asked[label].trim() === "");
    if (empty !== undefined) {
      setProblem(t("runCustomCommandDialog.fillInLabel", { label: empty }));
      return;
    }
    onRun(asked, dontAsk);
  };
  const title = imported ? t("runCustomCommandDialog.runACommandYouImported") : asks.length > 0 ? command.name : t("runCustomCommandDialog.nameQuestion", { name: command.name });

  return (
    <Dialog
      title={title}
      className="run-custom-command"
      error={problem}
      onCancel={onCancel}
      buttons={
        <>
          <Button kind="secondary" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button kind="primary" onClick={run} autoFocus={asks.length === 0}>
            {command.kind === "run" ? t("runCustomCommandDialog.run") : t("common.open")}
          </Button>
        </>
      }
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        {imported && <div className="dialog-warning custom-imported">{t("runCustomCommandDialog.nameCameWithSettingsYou", { name: command.name })}</div>}
        {asks.map((label, index) => (
          <Field key={label} label={label}>
            <input
              className="text-input"
              value={asked[label]}
              onChange={(event) => {
                setAsked((now) => ({ ...now, [label]: event.target.value }));
                setProblem(null);
              }}
              autoFocus={index === 0}
              spellCheck={false}
              autoCapitalize="off"
            />
          </Field>
        ))}
        <div className="custom-group">
          {!imported && (
            <span className="custom-preview-label">
              {command.kind === "run"
                ? t("runCustomCommandDialog.tributaryWillRunThisIn", { repository: values.repository })
                : command.kind === "file"
                  ? t("runCustomCommandDialog.tributaryWillOpenThisFile")
                  : t("runCustomCommandDialog.tributaryWillOpenThisPage")}
            </span>
          )}
          <pre className="custom-line">{line}</pre>
          {imported && command.kind === "run" && <span className="custom-preview-label">{t("runCustomCommandDialog.itRunsInRepository", { repository: values.repository })}</span>}
        </div>
        {!imported && command.confirm && asks.length === 0 && (
          <label className="checkbox">
            <input type="checkbox" checked={dontAsk} onChange={(event) => setDontAsk(event.target.checked)} />
            {t("runCustomCommandDialog.dontAskAgainForThis")}
          </label>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
