// Trying a custom command from its setup, and what it printed.
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { TryOutcome } from "../../app/useCustomCommands";
import { folderName, placeholdersOf, type CustomCommand } from "../../lib/customCommands";
import { useCustomRuns } from "../../lib/customRuns";
import { CheckIcon, PlayIcon, WarningIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import { type Shown, finished, triedIn } from "./shown";
import type { CommandSetupProps } from "../CommandSetup";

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
export function TryScope({ children }: { children: ReactNode }) {
  const [tried, setTried] = useState<Tried | null>(null);
  return <TriedContext.Provider value={{ tried, setTried }}>{children}</TriedContext.Provider>;
}

/**
 * "Try it": runs the command on the repository shown as it is (or opens its file or page),
 * asking first for the values it asks for. What it prints shows under it.
 */
export function TryIt({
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
export function TryOutput() {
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
