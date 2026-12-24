// One step of a custom command's setup, on a screen of its own.
import { type CommandRepository, type CommandStep, type CustomCommand } from "../../lib/customCommands";
import { type Shown, useOpensAWindow } from "./shown";
import type { KnownRepository } from "./RepositoryChips";
import type { CommandSetupProps } from "../CommandSetup";
import { KindStep, NameStep, PlacesStep } from "./steps";
import { WhatStep } from "./WhatStep";

/** One step's screen, the same whether it's a new command's step or a saved one's part being changed. */
export function StepScreen({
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
