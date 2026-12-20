// Custom commands (Settings → Custom commands): a program run in a repository's folder, with
// its arguments as they are and never through a shell, what it prints, and stopping it.
import { listen } from "@tauri-apps/api/event";
import { invoke } from "./invoke";
import type { CommandEnd, CommandOutput } from "./generated";
export type { CommandEnd, CommandOutput };

/**
 * Run `program` with `args` in the repository at `path`, as run `id` (any number not used by
 * another run that's going); as an app (`asApp`), it doesn't depend on Tributary staying
 * open. Resolves to how it ended once it has; what it prints comes to
 * `onCustomCommandOutput` meanwhile.
 */
export function runCustomCommand(id: number, path: string, program: string, args: string[], asApp = false): Promise<CommandEnd> {
  return invoke("run_custom_command", { id, path, program, args, asApp });
}

/** Stop run `id`, and what it started; resolves to false when it isn't running. */
export function stopCustomCommand(id: number): Promise<boolean> {
  return invoke("stop_custom_command", { id });
}

/** Calls `handler` with what each running custom command prints, as it comes. */
export function onCustomCommandOutput(handler: (output: CommandOutput) => void): Promise<() => void> {
  return listen<CommandOutput>("custom-command-output", (event) => handler(event.payload));
}

/**
 * Open `file` (a relative one is in the repository at `path`) with the app it opens with when
 * it's double-clicked, for a custom command that opens a file. Resolves to the file opened.
 */
export function openCustomFile(path: string, file: string): Promise<string> {
  return invoke("open_custom_file", { path, file });
}

/**
 * Whether `program`, typed as a custom command's program with its values filled in, can be run
 * in the repository at `path` ("" with none): not a folder, or a file that can't run by itself
 * (a document, like a .uproject). When it can't be told, it can.
 */
export function customProgramRuns(path: string, program: string): Promise<boolean> {
  return invoke("custom_program_runs", { path, program });
}

/**
 * Whether `program`, typed as a custom command's program with its values filled in, opens a
 * window of its own and stays open, like an editor, in the repository at `path` ("" with
 * none). Windows and macOS programs say so; on Linux, and for scripts, it's false.
 */
export function customProgramIsApp(path: string, program: string): Promise<boolean> {
  return invoke("custom_program_is_app", { path, program });
}
