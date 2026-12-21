// The custom command setup's smaller steps: what kind of command it is, where it's offered, its name and how it runs.
import { useId, type KeyboardEvent, type ReactNode } from "react";
import { shortcutLabel } from "../../app/appCommand";
import { PLACES, RUN_MODES, inAMenu, pickedForYou, runMode, suggestedName, withRunMode, type CommandKind, type CommandPlace, type CommandRepository, type CustomCommand, type RunMode } from "../../lib/customCommands";
import { isMac } from "../../lib/platform";
import { ActivityIcon, ClockIcon, WindowIcon } from "../Icons";
import { KindIcon, PlacePicture } from "../PlacePicture";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";
import { Question } from "./parts";
import { type KnownRepository, RepositoryChips } from "./RepositoryChips";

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
export function KindCard({ kind, picked, onPick }: { kind: CommandKind; picked?: boolean; onPick?: () => void }) {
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

export function KindStep({ kind, onPick }: { kind: CommandKind; onPick: (kind: CommandKind) => void }) {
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

// ---- Step 3: where you start it ----

export const PLACE_TEXT: Record<CommandPlace, { name: () => string; hint: () => ReactNode }> = {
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

export function PlacesStep({ command, change, site }: { command: CustomCommand; change: (part: Partial<CustomCommand>) => void; site: string }) {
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

export function NameStep({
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
