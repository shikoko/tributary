import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import type { LogEntry } from "../api";
import { copyText } from "../lib/clipboard";
import { relativeTime } from "../lib/format";
import type { HistoryEntry } from "../lib/history";
import { useCustomRuns, customRuns, type CustomRun } from "../lib/customRuns";
import { animate } from "../lib/motion";
import { ENTER_EASE, ENTER_MS, LEAVE_MS, direction, enterFrames, leaveFrames } from "../lib/switchSlide";
import { CheckIcon, CloseIcon, CopyIcon, DotIcon, RevertIcon, SpinnerIcon } from "./Icons";
import { SwitchHighlight } from "./SwitchHighlight";
import { Button } from "./ui/Button";
import { locale, t } from "../i18n";

interface Props {
  entries: LogEntry[];
  /** The open repository, so its commands can be told apart from other tabs'. */
  folder: string;
  onClear: () => void;
  onClose: () => void;
  /** What you did here with Tributary, newest first, and undoing it. */
  history: HistoryEntry[];
  canUndo: (entry: HistoryEntry) => { ok: boolean; why?: string };
  onUndo: (entry: HistoryEntry) => void;
  onClearHistory: () => void;
  /** Stop a custom command that's running. */
  onStopRun?: (id: number) => void;
}

/** What you did, newest first, each with Undo while it's still safe. */
function YourActions({ history, canUndo, onUndo }: Pick<Props, "history" | "canUndo" | "onUndo">) {
  if (history.length === 0) {
    return <div className="activity-empty">{t("activityPanel.nothingYetWhatYouDoHere")}</div>;
  }
  return (
    <>
      {history.map((entry) => {
        const state = canUndo(entry);
        return (
          <div key={entry.id} className={`history-entry${entry.undone ? " undone" : ""}`}>
            <span className="activity-time" title={new Date(entry.time).toLocaleString(locale())}>
              {relativeTime(entry.time / 1000)}
            </span>
            <span className="history-text">{entry.text}</span>
            {!entry.undone && entry.undo && !state.ok && state.why && (
              <span className="history-why" title={state.why}>
                {state.why.split(":")[0]}
              </span>
            )}
            {entry.undone ? (
              <span className="history-undone">{t("activityPanel.undone")}</span>
            ) : entry.undo ? (
              <Button kind="secondary" size="small" className="history-undo" disabled={!state.ok} title={state.ok ? t("activityPanel.undoEntrytext", { entryText: entry.text }) : state.why} onClick={() => onUndo(entry)}>
                <RevertIcon size={12} />
                {t("common.undo")}
              </Button>
            ) : (
              <span className="history-none" title={t("activityPanel.thisCantBeUndoneFromHere")}>
                —
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}

const time = new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * A command's row. Clicking it shows what the command printed, and a button that comes up
 * beside the command line, when you point at the row, copies the line: a button of its own
 * over the row's, as a button can't hold another. `label` is what the row says, read out for
 * its button.
 */
function CommandRow({ line, label, title, expanded, onToggle, lead, trail }: { line: string; label: string; title: string; expanded: boolean; onToggle: () => void; lead: ReactNode; trail: ReactNode }) {
  return (
    <div className="activity-row">
      <button className="activity-toggle" onClick={onToggle} aria-expanded={expanded} aria-label={label} title={title} />
      <div className="activity-line">
        {lead}
        <code className="activity-command">{line}</code>
        <Button kind="icon" size="small" className="activity-copy" onClick={() => copyText(line)} title={t("activityPanel.copyTheCommand")} aria-label={t("activityPanel.copyTheCommand")}>
          <CopyIcon size={13} />
        </Button>
        <span className="spacer" />
        {trail}
      </div>
    </div>
  );
}

/** What a command printed, with a button that copies it (none when it printed nothing). */
function Output({ output, children, more, scroller }: { output: string; children?: ReactNode; more?: ReactNode; scroller?: Ref<HTMLPreElement> }) {
  return (
    <div className="activity-output">
      {output && (
        <Button kind="icon" size="small" onClick={() => copyText(output)} title={t("activityPanel.copyTheOutput")} aria-label={t("activityPanel.copyTheOutput")}>
          <CopyIcon size={13} />
        </Button>
      )}
      {/* It scrolls when there's a lot: reachable with the keyboard, to scroll it with the arrow keys. */}
      <pre ref={scroller} tabIndex={0}>
        {output || children}
      </pre>
      {more}
    </div>
  );
}

/**
 * The run whose output is open. One that opened by itself, as it started, waits for the
 * command to print something: no empty box while it runs, nor once it ends having printed
 * nothing (clicking its row then shows that it printed nothing).
 */
export interface OpenRun {
  id: number;
  waits: boolean;
}

/**
 * Whether a run's output shows: it's the open one, and there's something to show (what it
 * printed, or the code it failed with), or it has ended and wasn't left waiting.
 */
export function showsOutput(run: Pick<CustomRun, "id" | "output" | "status" | "code">, open: OpenRun | null): boolean {
  if (open?.id !== run.id) return false;
  const something = run.output !== "" || (run.code !== null && run.code !== 0);
  return something || (run.status !== "running" && !open.waits);
}

/**
 * The custom commands that ran, oldest first, each with what it printed; Stop for one that's
 * running, and an app shown as open while it is.
 */
export function CustomRuns({ runs, folder, open, setOpen, onStop }: { runs: CustomRun[]; folder: string; open: OpenRun | null; setOpen: (open: OpenRun | null) => void; onStop?: (id: number) => void }) {
  const output = useRef<HTMLPreElement>(null);
  const shown = runs.find((run) => run.id === open?.id);
  // Follow what a running command prints.
  useEffect(() => {
    const element = output.current;
    if (element && shown?.status === "running") element.scrollTop = element.scrollHeight;
  }, [shown?.output, shown?.status]);
  if (runs.length === 0) return <div className="activity-empty">{t("activityPanel.noCustomCommandsHaveRun")}</div>;
  return (
    <>
      {runs.map((run) => {
        const expanded = showsOutput(run, open);
        const started = time.format(new Date(run.started));
        // An app that's still open: no spinner, nothing to stop (it's closed like any app).
        const stillOpen = run.status === "running" && run.app;
        const badge = stillOpen ? t("activityPanel.open") : run.status === "running" ? t("activityPanel.running") : run.status === "stopped" ? t("activityPanel.stopped") : null;
        const elsewhere = run.folder !== folder ? run.folder.split(/[\\/]/).pop() : null;
        const took = run.ended === null ? "" : duration(run.ended - run.started);
        return (
          <div key={run.id} className={`activity-entry custom-run${run.status === "failed" ? " failed" : ""}`}>
            <div className="custom-run-line">
              <CommandRow
                line={run.line}
                label={[started, run.name, run.line, badge, elsewhere, took].filter(Boolean).join(" ")}
                title={run.folder}
                expanded={expanded}
                onToggle={() => setOpen(expanded ? null : { id: run.id, waits: false })}
                lead={
                  <>
                    <span className="activity-time">{started}</span>
                    <span className={`activity-status${run.status === "done" || stillOpen ? " ok" : ""}${stillOpen ? " open" : run.status === "running" ? " running" : ""}`}>
                      {stillOpen ? <DotIcon size={12} /> : run.status === "running" ? <SpinnerIcon size={12} className="spin" /> : run.status === "done" ? <CheckIcon size={12} /> : <CloseIcon size={12} />}
                    </span>
                    <span className="custom-run-name">{run.name}</span>
                  </>
                }
                trail={
                  <>
                    {badge && (
                      <span className={`activity-badge${stillOpen ? " custom-open" : run.status === "running" ? " custom-running" : ""}`}>
                        <span className="chip-text">{badge}</span>
                      </span>
                    )}
                    {elsewhere && (
                      <span className="activity-folder">
                        <span className="chip-text">{elsewhere}</span>
                      </span>
                    )}
                    <span className="activity-duration">{took}</span>
                  </>
                }
              />
              {run.status === "running" && !run.app && onStop && (
                <Button kind="secondary" size="small" className="custom-run-stop" onClick={() => onStop(run.id)} aria-label={t("activityPanel.stopName", { name: run.name })}>
                  {t("activityPanel.stop")}
                </Button>
              )}
            </div>
            {expanded && (
              <Output
                output={run.output}
                scroller={output}
                more={run.code !== null && run.code !== 0 && <div className="custom-run-code">{t("activityPanel.exitCode", { code: String(run.code) })}</div>}
              >
                {run.status === "running" ? "" : t("activityPanel.noOutput")}
              </Output>
            )}
          </div>
        );
      })}
    </>
  );
}

/** The git commands Tributary ran, newest at the bottom, each with what git printed. */
export function GitCommands({ entries, onlyHere, open, setOpen }: { entries: LogEntry[]; onlyHere: boolean; open: number | null; setOpen: (id: number | null) => void }) {
  if (entries.length === 0) return <div className="activity-empty">{t("activityPanel.noGitCommandsYet")}</div>;
  return (
    <>
      {entries.map((entry) => {
        const line = commandLine(entry);
        const started = time.format(new Date(entry.started));
        const badge = entry.background ? t("activityPanel.background") : null;
        const elsewhere = onlyHere ? null : entry.folder.split(/[\\/]/).pop();
        const took = duration(entry.durationMs);
        return (
          <div key={entry.id} className={`activity-entry${entry.success ? "" : " failed"}`}>
            <CommandRow
              line={line}
              label={[started, line, badge, elsewhere, took].filter(Boolean).join(" ")}
              title={entry.folder}
              expanded={open === entry.id}
              onToggle={() => setOpen(open === entry.id ? null : entry.id)}
              lead={
                <>
                  <span className="activity-time">{started}</span>
                  <span className={`activity-status${entry.success ? " ok" : ""}`}>{entry.success ? <CheckIcon size={12} /> : <CloseIcon size={12} />}</span>
                </>
              }
              trail={
                <>
                  {badge && (
                    <span className="activity-badge">
                      <span className="chip-text">{badge}</span>
                    </span>
                  )}
                  {elsewhere && (
                    <span className="activity-folder">
                      <span className="chip-text">{elsewhere}</span>
                    </span>
                  )}
                  <span className="activity-duration">{took}</span>
                </>
              }
            />
            {open === entry.id && <Output output={entry.output}>{t("activityPanel.noOutput")}</Output>}
          </div>
        );
      })}
    </>
  );
}

/** An argument as it would be typed in a terminal. */
function quote(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function commandLine(entry: LogEntry): string {
  return ["git", ...entry.args.map(quote)].join(" ");
}

function duration(ms: number): string {
  return ms < 1000 ? t("activityPanel.msMs", { ms }) : `${(ms / 1000).toFixed(1)} s`;
}

/** The git commands Tributary ran, newest at the bottom, with what git printed. */
const TABS = ["actions", "commands", "custom"] as const;
type Tab = (typeof TABS)[number];

export function ActivityPanel({ entries, folder, onClear, onClose, history, canUndo, onUndo, onClearHistory, onStopRun }: Props) {
  const [open, setOpen] = useState<number | null>(null);
  const [onlyHere, setOnlyHere] = useState(true);
  const [tab, setTab] = useState<Tab>("actions");
  // The tab whose list is shown: the picked one, once the last one's list has faded out.
  const [listTab, setListTab] = useState<Tab>(tab);
  const way = useRef<1 | -1>(1);
  const leaving = useRef<Animation | null>(null);
  const [openRun, setOpenRun] = useState<OpenRun | null>(null);
  const runs = useCustomRuns();
  const list = useRef<HTMLDivElement>(null);
  const description = useRef<HTMLSpanElement>(null);
  const shown = onlyHere ? entries.filter((entry) => entry.folder === folder) : entries;

  // Another tab picked: its words show at once, and the list there fades out, a little way
  // back from the side of the tab picked, before the picked tab's comes in. Picked again while
  // it fades, the tab picked last comes in; the list's own tab again, it stays.
  const target = useRef<Tab>(tab);
  useEffect(() => {
    target.current = tab;
    if (listTab === tab) {
      leaving.current?.cancel();
      leaving.current = null;
      return;
    }
    way.current = direction(TABS, listTab, tab);
    if (leaving.current) return;
    const element = list.current;
    const animation = element && animate(element, leaveFrames(way.current), { duration: LEAVE_MS, easing: "ease-in", fill: "forwards" });
    if (!animation) {
      setListTab(tab);
      return;
    }
    leaving.current = animation;
    animation.finished.then(
      () => {
        if (leaving.current === animation) setListTab(target.current);
      },
      () => {},
    );
  }, [tab, listTab]);

  // The picked tab's list glides in from its side as it fades in, and what the tab shows fades in.
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    leaving.current?.cancel();
    leaving.current = null;
    if (list.current) animate(list.current, enterFrames(way.current), { duration: ENTER_MS, easing: ENTER_EASE });
  }, [listTab]);
  const firstTab = useRef(true);
  useLayoutEffect(() => {
    if (firstTab.current) {
      firstTab.current = false;
      return;
    }
    if (description.current) animate(description.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
  }, [tab]);

  // A custom command asked to be shown: its tab, with it open. Just started, its output
  // shows once it prints something.
  const asked = runs.shown;
  useEffect(() => {
    if (!asked) return;
    setTab("custom");
    setOpenRun({ id: asked.id, waits: customRuns.get().runs.find((run) => run.id === asked.id)?.status === "running" });
  }, [asked]);

  // Follow new commands as they come in (your actions are newest first).
  useEffect(() => {
    const element = list.current;
    if (element) element.scrollTop = listTab === "actions" ? 0 : element.scrollHeight;
  }, [shown.length, history.length, runs.runs.length, listTab]);

  const about = tab === "actions" ? t("activityPanel.whatYouDidHereWithUndo") : tab === "commands" ? t("activityPanel.everyGitCommandTributaryRunsAnd") : t("activityPanel.yourOwnCommandsAndWhatThey");

  return (
    <section className="activity-panel" aria-label={t("common.activity")}>
      <header className="activity-header">
        <strong className="activity-title">{t("common.activity")}</strong>
        <div className="diff-switch" role="tablist" aria-label={t("common.show")}>
          <SwitchHighlight on={tab} />
          <button role="tab" className={tab === "actions" ? "selected" : undefined} aria-selected={tab === "actions"} onClick={() => setTab("actions")}>
            <span className="button-label">{t("activityPanel.yourActions")}</span>
          </button>
          <button role="tab" className={tab === "commands" ? "selected" : undefined} aria-selected={tab === "commands"} onClick={() => setTab("commands")}>
            <span className="button-label">{t("activityPanel.gitCommands")}</span>
          </button>
          <button role="tab" className={tab === "custom" ? "selected" : undefined} aria-selected={tab === "custom"} onClick={() => setTab("custom")}>
            <span className="button-label">{t("customCommands.customCommands")}</span>
          </button>
        </div>
        <span className="muted activity-about" title={about} ref={description}>
          {about}
        </span>
        <span className="spacer" />
        {tab === "commands" && (
          <label className="checkbox small">
            <input type="checkbox" checked={onlyHere} onChange={(event) => setOnlyHere(event.target.checked)} />
            <span className="activity-only-here">{t("activityPanel.thisRepositoryOnly")}</span>
          </label>
        )}
        <Button
          kind="secondary" size="small"
          onClick={tab === "actions" ? onClearHistory : tab === "commands" ? onClear : customRuns.clear}
          disabled={tab === "actions" ? history.length === 0 : tab === "commands" ? shown.length === 0 : !runs.runs.some((run) => run.status !== "running")}
        >
          {t("activityPanel.clear")}
        </Button>
        <Button kind="icon" onClick={onClose} aria-label={t("activityPanel.closeActivity")} title={t("common.close")}>
          <CloseIcon size={14} />
        </Button>
      </header>
      <div className="activity-list" ref={list}>
        {listTab === "actions" && <YourActions history={history} canUndo={canUndo} onUndo={onUndo} />}
        {listTab === "custom" && <CustomRuns runs={runs.runs} folder={folder} open={openRun} setOpen={setOpenRun} onStop={onStopRun} />}
        {listTab === "commands" && <GitCommands entries={shown} onlyHere={onlyHere} open={open} setOpen={setOpen} />}
      </div>
    </section>
  );
}
