// Saying what a custom command does and how it runs, its suggested name, and what's wrong at each step of setting one up.
import { t, list } from "../../i18n";
import { type CommandPlace, type CustomCommand, PLACES, folderName } from "./model";
import { placeholdersOf } from "./placeholders";

/**
 * How a program runs: its output shown in the Activity panel until it's done, in the
 * background with a message when it's done, or as an app that stays open, shown as open (with
 * its output) until it's closed.
 */
export type RunMode = "output" | "background" | "app";

export const RUN_MODES: readonly RunMode[] = ["output", "background", "app"];

/**
 * How `command` runs, given whether its program opens a window of its own (`opensAWindow`):
 * as it's set, or when it isn't, as an app if it does.
 */
export function runMode(command: Pick<CustomCommand, "quiet" | "app">, opensAWindow: boolean): RunMode {
  if (command.app === true) return "app";
  if (command.quiet) return "background";
  return command.app === undefined && opensAWindow ? "app" : "output";
}

/** Whether `command` runs as an app only because its program opens a window of its own. */
export function pickedForYou(command: Pick<CustomCommand, "quiet" | "app">, opensAWindow: boolean): boolean {
  return command.app === undefined && !command.quiet && opensAWindow;
}

/**
 * What to change for `command` to run as `mode`: left to its program when that gives the same,
 * so a program that opens a window still runs as an app if it's changed to one that does.
 */
export function withRunMode(mode: RunMode, opensAWindow: boolean): Pick<CustomCommand, "quiet" | "app"> {
  const app = mode === "app";
  return { quiet: mode === "background", app: app === opensAWindow ? undefined : app };
}

/** A place in a hint, like "the commit menu". */
function placeName(place: CommandPlace): string {
  if (place === "commit") return t("customCommands.theCommitMenu");
  if (place === "branch") return t("customCommands.theBranchMenu");
  if (place === "open") return t("customCommands.theOpenMenu");
  return t("customCommands.theCommandPalette");
}

/**
 * A command's hint in Settings: where it's offered, and how it runs (`opensAWindow`: whether
 * its program opens a window of its own, when that's known).
 */
export function describeCommand(command: CustomCommand, opensAWindow = false): string {
  const places = PLACES.filter((place) => command.places.includes(place)).map(placeName);
  const parts = [places.length > 0 ? t("customCommands.inPlaces", { places: list(places) }) : t("customCommands.notInAnyMenu")];
  if (command.direct && inAMenu(command)) parts.push(t("customCommands.inTheMenuItself"));
  if (command.repositories.length > 0) parts.push(t("customCommands.onlyInRepository", { repository: list(command.repositories.map(folderName)) }));
  const { asks } = placeholdersOf(command);
  if (asks.length > 0) parts.push(t("customCommands.asksForLabelsFirst", { labels: list(asks.map((label) => `“${label}”`)) }));
  const mode = runMode(command, opensAWindow);
  if (command.kind === "run" && mode === "background") parts.push(t("customCommands.runsInTheBackground"));
  if (command.kind === "run" && mode === "app") parts.push(t("customCommands.staysOpenLikeAnApp"));
  if (!command.confirm && asks.length === 0) parts.push(command.kind === "run" ? t("customCommands.runsWithoutAsking") : t("customCommands.opensWithoutAsking"));
  return parts.join(" ");
}

/** How a command is set to run, in a few words each: "Only in studio", "Shows its output", "Asks before it runs". */
export function optionWords(command: CustomCommand, opensAWindow = false): string[] {
  const words = [
    command.repositories.length > 0 ? t("customCommands.onlyInName", { repository: list(command.repositories.map(folderName)) }) : t("customCommands.inEveryRepository"),
  ];
  if (command.kind === "run") words.push(RUN_MODE_WORDS[runMode(command, opensAWindow)]());
  if (command.kind === "run") words.push(command.confirm ? t("customCommands.asksBeforeItRuns") : t("customCommands.runsWithoutAskingShort"));
  else words.push(command.confirm ? t("customCommands.asksBeforeItOpens") : t("customCommands.opensWithoutAskingShort"));
  return words;
}

const RUN_MODE_WORDS: Record<RunMode, () => string> = {
  output: () => t("customCommands.showsItsOutput"),
  background: () => t("customCommands.runsInTheBackgroundShort"),
  app: () => t("customCommands.anAppThatStaysOpen"),
};

/** A name for a command that opens a file or a web page: "Open Feast.uproject", "Open ci.example.com". */
export function suggestedName(command: Pick<CustomCommand, "kind" | "program">): string {
  const what = command.program.trim();
  if (!what || command.kind === "run") return "";
  if (command.kind === "web") {
    const host = /^https?:\/\/([^/?#\s{}]+)/i.exec(what)?.[1];
    return host ? t("customCommands.openName", { name: host.replace(/^www\./i, "") }) : "";
  }
  const name = folderName(what);
  return name && !/[{}]/.test(name) ? t("customCommands.openName", { name }) : "";
}

/** Whether it's in the commit or branch menu, where it can be in the menu itself. */
export function inAMenu(command: Pick<CustomCommand, "places">): boolean {
  return command.places.includes("commit") || command.places.includes("branch");
}

/** The parts of a command, in the order they're set up: what it does, what it runs, where it's started, and its name. */
export type CommandStep = "kind" | "what" | "places" | "name";

export const STEPS: readonly CommandStep[] = ["kind", "what", "places", "name"];

/** Why a command's `step` isn't ready, or null. */
export function stepProblem(command: CustomCommand, step: CommandStep, others: CustomCommand[]): string | null {
  if (step === "what") {
    const what = command.program.trim();
    if (command.kind === "file") return what ? null : t("customCommands.chooseTheFileItOpens");
    if (command.kind === "web") {
      if (!what) return t("customCommands.typeTheAddressOfThePage");
      return /^(https?:\/\/|\{)/i.test(what) ? null : t("customCommands.theAddressStartsWithHttps");
    }
    return what ? null : t("customCommandDialog.chooseTheProgramItRuns");
  }
  if (step === "places") return command.places.length > 0 ? null : t("customCommands.pickAtLeastOnePlace");
  if (step === "name") {
    const name = command.name.trim();
    if (!name) return t("customCommandDialog.giveItAName");
    if (others.some((other) => other.id !== command.id && other.name.trim().toLowerCase() === name.toLowerCase())) {
      return t("customCommandDialog.anotherCommandIsCalledName", { name: `“${name}”` });
    }
  }
  return null;
}

/** Why a command can't be saved, or null: the first of its steps that isn't ready. */
export function commandProblem(command: CustomCommand, others: CustomCommand[]): string | null {
  for (const step of STEPS) {
    const problem = stepProblem(command, step, others);
    if (problem) return problem;
  }
  return null;
}

/** The step a problem from `commandProblem` is in, to go back to it. */
export function problemStep(command: CustomCommand, others: CustomCommand[]): CommandStep | null {
  return STEPS.find((step) => stepProblem(command, step, others) !== null) ?? null;
}
