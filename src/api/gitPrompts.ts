// Questions git asks for something someone started (a push, a pull): an SSH key's passphrase,
// a user name and password, whether to trust a server connected to for the first time.
import { listen } from "@tauri-apps/api/event";
import { invoke } from "./invoke";
import type { GitPrompt, GitPromptAnswer, GitQuestion } from "./generated";
export type { GitPrompt, GitPromptAnswer, GitQuestion };

/** Calls `handler` with each question git asks from now on. */
export function onGitPrompt(handler: (prompt: GitPrompt) => void): Promise<() => void> {
  return listen<GitPrompt>("git-prompt", (event) => handler(event.payload));
}

/** Calls `handler` with a question's id when it isn't waiting any more (its command ended). */
export function onGitPromptClosed(handler: (id: number) => void): Promise<() => void> {
  return listen<number>("git-prompt-closed", (event) => handler(event.payload));
}

/** Answer question `id` with what was typed, or with null when it was cancelled. */
export function answerGitPrompt(id: number, answer: GitPromptAnswer | null): Promise<void> {
  return invoke("answer_git_prompt", { id, answer });
}
