// Typing a custom command's line in Settings: the values offered after a "{", and putting a
// value where the cursor is.
import { openQuote, type Placeholder } from "./customCommands";

/** The values offered, in the order they're offered: the ones people use most first, then "Ask me…". */
export const OFFERED: readonly (Placeholder | "ask")[] = ["folder", "branch", "sha", "remote", "repository", "ask"];

/** A value being typed after a "{" just before `caret`: where the "{" is, and what's typed after it so far. */
export function braceAt(text: string, caret: number): { from: number; typed: string } | null {
  const match = /\{([a-zA-Z]*)$/.exec(text.slice(0, caret));
  if (!match) return null;
  // "{{" is a brace written twice, not a value.
  if (match.index > 0 && text[match.index - 1] === "{") return null;
  return { from: match.index, typed: match[1] };
}

/** The values what's typed after a "{" could be the start of. */
export function offersFor(typed: string): (Placeholder | "ask")[] {
  const start = typed.toLowerCase();
  return OFFERED.filter((name) => name.startsWith(start));
}

/** What a value is written as: "{folder}", or "{ask:Value}" with `label`. */
export function token(name: Placeholder | "ask", label: string): string {
  return name === "ask" ? `{ask:${label}}` : `{${name}}`;
}

/**
 * `text` with the value being typed from `from` (its "{") to `caret` made into `name`: the
 * rest of a value already there after the cursor, up to its "}", is replaced too. The cursor
 * goes after it, or "Ask me…"'s label is selected, to type over.
 */
export function complete(text: string, from: number, caret: number, name: Placeholder | "ask", label: string): { value: string; select: [number, number] } {
  const rest = /^[a-zA-Z]*(:[^{}]*)?\}?/.exec(text.slice(caret))?.[0] ?? "";
  const written = token(name, label);
  const value = text.slice(0, from) + written + text.slice(caret + rest.length);
  const end = from + written.length;
  return { value, select: name === "ask" ? [from + 5, end - 1] : [end, end] };
}

/**
 * `written` (a value, like "{branch}") put in `text` in place of `start`…`end`. On a command
 * line (`spaced`), after a finished argument it's an argument of its own, a space before it;
 * after something a value goes on from ("--branch=", "{folder}/", a letter alone like "v")
 * it's part of that one.
 */
export function insertValue(text: string, start: number, end: number, written: string, spaced: boolean): { value: string; select: [number, number] } {
  const before = text.slice(0, start);
  // After a quote that closes an argument, it's a new one; after one that opens it, it's in it.
  const closed = /["']$/.test(before) && !openQuote(before);
  const space = spaced && before !== "" && (closed || (!/[\s=:/\\@.,_({["'-]$/.test(before) && !/(^|\s)[a-zA-Z]$/.test(before)));
  const inserted = space ? ` ${written}` : written;
  const value = before + inserted + text.slice(end);
  const at = start + inserted.length;
  // "Ask me…": its label selected, to type over.
  const ask = /^\{ask:([^{}]*)\}$/.exec(written);
  return { value, select: ask ? [at - 1 - ask[1].length, at - 1] : [at, at] };
}
