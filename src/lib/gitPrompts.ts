/**
 * The window for git's questions (GitPromptDialog): which are waiting, what each asks for,
 * and what goes back to git.
 */
import type { GitPrompt, GitPromptAnswer, GitQuestion } from "../api";

/** The questions waiting, oldest first, with `prompt` asked too (once, however often it's told). */
export function withPrompt(prompts: GitPrompt[], prompt: GitPrompt): GitPrompt[] {
  return prompts.some((waiting) => waiting.id === prompt.id) ? prompts : [...prompts, prompt];
}

/** The questions waiting, without the one with `id` (answered, or no longer waiting). */
export function withoutPrompt(prompts: GitPrompt[], id: number): GitPrompt[] {
  return prompts.filter((waiting) => waiting.id !== id);
}

/** An SSH key's name, from its file: "/home/maya/.ssh/id_ed25519" → "id_ed25519". */
export function keyName(path: string | null): string | null {
  if (!path) return null;
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** What the window asks for: something secret, a user name and something secret, or nothing to type (a yes or no, a notice). */
export type PromptFields = "secret" | "nameAndSecret" | "none";

export function fieldsFor(question: GitQuestion): PromptFields {
  switch (question.kind) {
    case "signIn":
      return "nameAndSecret";
    case "newHost":
    case "confirm":
    case "touch":
      return "none";
    default:
      return "secret";
  }
}

/** Whether what's typed can be sent: a sign-in needs both, a passphrase or password something. */
export function canAnswer(question: GitQuestion, user: string, secret: string): boolean {
  switch (fieldsFor(question)) {
    case "nameAndSecret":
      return user.trim() !== "" && secret !== "";
    case "secret":
      return question.kind === "other" || secret !== "";
    case "none":
      return question.kind !== "touch";
  }
}

/** What goes back to git: the user name with the password for a sign-in, "yes" to a yes or no, otherwise what was typed. */
export function answerFor(question: GitQuestion, user: string, secret: string): GitPromptAnswer {
  switch (question.kind) {
    case "signIn":
      return { text: user.trim(), password: secret };
    case "newHost":
    case "confirm":
      return { text: "yes" };
    default:
      return { text: secret };
  }
}

/** Who a password is for: "git@example.com", or the host alone. */
export function account(question: Extract<GitQuestion, { kind: "password" }>): string {
  return question.user ? `${question.user}@${question.host}` : question.host;
}
