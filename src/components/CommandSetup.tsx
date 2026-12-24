// Setting up a custom command, on a page of its own in Settings: a new one step by step (what
// it does, what it runs, where it's started, its name), and a saved one as a summary of those
// same parts, each opening its step's own screen to change it. The steps' own screens are in
// commandSetup/.
import { useRef, useState, type ReactNode } from "react";
import type { CommandEdit, TryOutcome } from "../app/useCustomCommands";
import { PLACES, STEPS, describeCommand, optionWords, stepProblem, suggestedName, type CommandRepository, type CommandStep, type CustomCommand } from "../lib/customCommands";
import { CheckIcon } from "./Icons";
import { PlacePicture } from "./PlacePicture";
import { SettingsPageButtons, useCloseSettings } from "./SettingsDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import type { KnownRepository } from "./commandSetup/RepositoryChips";
import { finished, useOpensAWindow, useShown } from "./commandSetup/shown";
import { BackLink, Problem, STEP_LABELS } from "./commandSetup/parts";
import { StepScreen } from "./commandSetup/StepScreen";
import { TryIt, TryOutput, TryScope } from "./commandSetup/TryIt";
import { KindCard, PLACE_TEXT } from "./commandSetup/steps";
import { shownIn } from "./commandSetup/WhatStep";
import { CommandPreview } from "./commandSetup/CommandPreview";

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
