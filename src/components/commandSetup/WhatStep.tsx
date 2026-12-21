// The custom command setup's step for what it runs: the program and its arguments, or a file to open.
import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { customProgramRuns } from "../../api/customCommands";
import { runWith, slashAfterFolder } from "../../lib/commandSetup";
import { folderName, fromLine, joinLine, renamePlaceholder, type CommandKind, type CommandRepository, type CommandValues, type CustomCommand, type Placeholder } from "../../lib/customCommands";
import { relativeTo } from "../../lib/paths";
import { isWindows } from "../../lib/platform";
import { FileIcon, FolderIcon, WarningIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";
import { type Shown, programToCheck } from "./shown";
import type { CommandSetupProps } from "../CommandSetup";
import { Question } from "./parts";
import { Mistakes, ValueBox } from "./ValueBox";
import { TryIt, TryOutput, TryScope } from "./TryIt";
import { CommandPreview } from "./CommandPreview";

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
export function shownIn(repository: string, branch: string | null): string {
  return branch ? t("commandSetup.inRepositoryOnBranch", { repository, branch }) : t("commandSetup.inRepository", { repository });
}

/** The repository's folder, in a path picked from it, as `{folder}`-free relative path; or the whole path. */
function pickedPath(picked: string, repository: CommandRepository | null, prefix: string): string {
  const inside = repository ? relativeTo(repository.path, picked) : null;
  return inside ? `${prefix}${inside}` : picked;
}

export function WhatStep({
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
