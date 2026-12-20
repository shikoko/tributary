// The custom commands that ran or are running, with what they printed, for the Activity
// panel's Custom commands tab. Kept for the whole window (every tab's), newest last.
import { useSyncExternalStore } from "react";

export interface CustomRun {
  /** Also the backend's id for it, while it runs. */
  id: number;
  /** The command's name, like "Deploy to staging". */
  name: string;
  /** What ran, as a command line. */
  line: string;
  /** The repository it ran in. */
  folder: string;
  started: number;
  /** When it finished, or null while it runs. */
  ended: number | null;
  status: "running" | "done" | "failed" | "stopped";
  /** Its exit code, once it has one. */
  code: number | null;
  /** What it printed (stdout and stderr together), the end of it when there's a lot. */
  output: string;
  /** Runs without showing the panel: a message says when it's done. */
  quiet: boolean;
  /** An app that stays open: while it runs, it's shown as open, not as running. */
  app: boolean;
}

/** How much of a run's output is kept: its end. */
export const OUTPUT_LIMIT = 200_000;
/** How many runs are kept: the newest. */
export const RUNS_KEPT = 50;

interface State {
  runs: CustomRun[];
  /** A run to show in the Activity panel (with when it was asked for, to ask again). */
  shown: { id: number; at: number } | null;
}

let state: State = { runs: [], shown: null };
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const listener of listeners) listener();
}

function update(id: number, change: (run: CustomRun) => CustomRun) {
  if (!state.runs.some((run) => run.id === id)) return;
  set({ ...state, runs: state.runs.map((run) => (run.id === id ? change(run) : run)) });
}

/** Keeps the end of `text` when it's longer than the limit, from the start of a line. */
export function trimOutput(text: string, limit = OUTPUT_LIMIT): string {
  if (text.length <= limit) return text;
  const end = text.slice(text.length - limit);
  const line = end.indexOf("\n");
  return `…\n${line >= 0 ? end.slice(line + 1) : end}`;
}

export const customRuns = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  start(run: Omit<CustomRun, "started" | "ended" | "status" | "code" | "output">, now = Date.now()) {
    const added: CustomRun = { ...run, started: now, ended: null, status: "running", code: null, output: "" };
    set({ ...state, runs: [...state.runs.filter((one) => one.id !== run.id), added].slice(-RUNS_KEPT) });
  },
  print(id: number, text: string) {
    update(id, (run) => ({ ...run, output: trimOutput(run.output + text) }));
  },
  /** It ended: with its exit code (none when it was stopped, or couldn't start: `error` says why). */
  finish(id: number, end: { code: number | null; stopped: boolean; error?: string }, now = Date.now()) {
    update(id, (run) => ({
      ...run,
      ended: now,
      code: end.code,
      status: end.stopped ? "stopped" : end.error !== undefined || end.code !== 0 ? "failed" : "done",
      output: end.error === undefined ? run.output : trimOutput(`${run.output}${run.output && !run.output.endsWith("\n") ? "\n" : ""}${end.error}`),
    }));
  },
  show(id: number, now = Date.now()) {
    set({ ...state, shown: { id, at: now } });
  },
  /** Forget the runs that have finished. */
  clear() {
    set({ runs: state.runs.filter((run) => run.status === "running"), shown: null });
  },
  /** For tests: start afresh. */
  reset() {
    set({ runs: [], shown: null });
  },
};

/** The runs, and the one asked to be shown, kept up to date. */
export function useCustomRuns(): State {
  return useSyncExternalStore(customRuns.subscribe, customRuns.get, customRuns.get);
}

/** Words in a line that says what went wrong. */
const TROUBLE = /\b(error|fatal|failed|failure|denied|refused|not found|no such|cannot|can't|couldn't|unable|invalid)\b/i;

/**
 * The line that says best why a run failed, for its message: the last one that mentions an
 * error (a program's last lines are often its usage), or else the last line.
 */
export function whyItFailed(output: string): string | null {
  const lines = output.split(/\r?\n|\r/).map((line) => line.trim()).filter(Boolean);
  const line = [...lines].reverse().find((one) => TROUBLE.test(one)) ?? lines[lines.length - 1];
  if (!line) return null;
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}
