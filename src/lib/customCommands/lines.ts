// A custom command's program and arguments as one line to type: split into pieces, joined back, and shown short.
import type { CommandValues, CustomCommand } from "./model";
import { fill } from "./placeholders";

/**
 * A command line in its pieces, the program first, as a terminal splits it: at spaces, with
 * quotes ("…" or '…') keeping spaces, or the other quote, in one piece. A backslash is only
 * a backslash, as in Windows' paths. A quote that isn't closed goes on to the end.
 */
export function splitLine(line: string): string[] {
  const pieces: string[] = [];
  let piece = "";
  let started = false;
  let quote: string | null = null;
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null;
      else piece += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) pieces.push(piece);
      piece = "";
      started = false;
    } else {
      piece += char;
      started = true;
    }
  }
  if (started) pieces.push(piece);
  return pieces;
}

/** Whether `line` has a quote that isn't closed. */
export function openQuote(line: string): boolean {
  let quote: string | null = null;
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
  }
  return quote !== null;
}

/** A piece as it's typed on a command line: as it is, or in quotes when it's empty or has a space or a quote in it. */
export function shown(piece: string): string {
  if (piece !== "" && !/[\s"']/.test(piece)) return piece;
  if (!piece.includes('"')) return `"${piece}"`;
  if (!piece.includes("'")) return `'${piece}'`;
  // Both quotes: each " on its own, in the other quotes.
  return piece
    .split('"')
    .map((part) => `"${part}"`)
    .join(`'"'`);
}

/** Pieces as one command line, as `splitLine` reads it back. */
export function joinLine(pieces: string[]): string {
  return pieces.map(shown).join(" ");
}

/** The command line, to show: the program and its arguments, quoted where they need it. */
export function commandLine(program: string, args: string[]): string {
  return joinLine([program, ...args]);
}

/** What a command runs or opens, as typed: its placeholders as they are. */
export function typedLine(command: Pick<CustomCommand, "kind" | "program" | "args">): string {
  return command.kind === "run" ? commandLine(command.program.trim(), command.args) : command.program.trim();
}

/** A command's program and arguments from the line they were typed as. */
export function fromLine(line: string): { program: string; args: string[] } {
  const [program = "", ...args] = splitLine(line);
  return { program, args };
}

/** What a command will run or open with `values`, to show it: values asked for and not typed yet are shown as <Label>. */
export function previewLine(command: Pick<CustomCommand, "kind" | "program" | "args">, values: CommandValues): string {
  const missing = (name: string) => (name.startsWith("ask:") ? `<${name.slice(4)}>` : `{${name}}`);
  if (command.kind !== "run") return fill(command.program.trim(), values, missing);
  return commandLine(fill(command.program.trim(), values, missing), command.args.map((arg) => fill(arg, values, missing)));
}

/** A program's file name and the folder it's in ("" for one found by its name alone, "." for one at the top of the repository). */
export function programParts(program: string): { name: string; folder: string } {
  const path = program.trim();
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (cut < 0) return { name: path, folder: "" };
  const folder = path.slice(0, cut);
  return { name: path.slice(cut + 1), folder: folder === "" ? path.slice(0, 1) : folder };
}

/** Where a program is, by how it's written: a whole path, in the home folder, in the repository, or found by its name. */
export function programPlace(program: string): "path" | "repository" | "search" {
  const path = program.trim();
  if (/^([a-zA-Z]:[\\/]|[\\/]|~[\\/]|\{folder\})/.test(path)) return "path";
  return /[\\/]/.test(path) ? "repository" : "search";
}

/**
 * A command line cut to about `max` characters for a menu, with "…" in the middle: the program
 * at the start, and more of the end, where the values filled in and the options usually are.
 * Each side is cut where an argument, or a folder in a path, starts or ends.
 */
export function shortLine(line: string, max = 64): string {
  if (line.length <= max) return line;
  const room = max - 3;
  // The start: two fifths at most, up to the last space in it (the program at least).
  let head = line.slice(0, Math.floor(room * 0.4));
  const space = head.lastIndexOf(" ");
  if (space > 0) head = head.slice(0, space);
  // The end: the rest, from the first space or "/" or "\\" in its first third.
  let tail = line.slice(line.length - (room - head.length));
  const cut = tail.search(/[ /\\]/);
  if (cut >= 0 && cut < tail.length / 3) tail = tail.slice(cut + 1);
  return `${head.trimEnd()} … ${tail.trimStart()}`;
}
