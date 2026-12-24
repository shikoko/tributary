// A conflicted file's text, split into what merged cleanly and the conflicts git marked:
//
//   <<<<<<< HEAD
//   your lines
//   ||||||| base        (only with merge.conflictStyle diff3 or zdiff3)
//   the lines before either change
//   =======
//   their lines
//   >>>>>>> feature
//
// Each conflict is resolved with a choice, and the file is put back together from them.

/** Whose lines: yours, or the other side's. */
export type Side = "mine" | "theirs";
export const SIDES: Side[] = ["mine", "theirs"];

export interface Conflict {
  kind: "conflict";
  /** Your side's lines and theirs, each with its line endings. */
  mine: string;
  theirs: string;
  /** What it was before either change, when git wrote it. */
  base: string | null;
}

export type Segment = { kind: "text"; text: string } | Conflict;

/** What a conflict is fixed with. */
export type Choice =
  /** All of one side, and none of the other. */
  | { kind: "side"; side: Side }
  /** Some lines of each (their places from 0, in order), with one side's before the other's. */
  | { kind: "lines"; mine: number[]; theirs: number[]; first: Side }
  /** Text written in the app. */
  | { kind: "text"; text: string };

const other = (side: Side): Side => (side === "mine" ? "theirs" : "mine");

/** The lines of `text`, each with its line ending ("\n" or "\r\n", none for a last line without one). */
export function linesOf(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** Whether `line` is a conflict marker made of `char` (seven of them, then a space or the end). */
function isMarker(line: string, char: string): boolean {
  const marker = char.repeat(7);
  if (!line.startsWith(marker)) return false;
  const rest = line.slice(7);
  return rest === "" || rest.startsWith(" ") || rest.startsWith("\n") || rest.startsWith("\r");
}

/**
 * Split `text` into clean stretches and conflicts; null when its markers don't add up.
 * With `theirsFirst`, their lines are the ones on top in each conflict, as git writes them
 * while rebasing.
 */
export function parseConflicts(text: string, theirsFirst = false): Segment[] | null {
  const segments: Segment[] = [];
  let clean = "";
  let current: { part: "top" | "base" | "bottom"; top: string; base: string | null; bottom: string } | null = null;
  for (const line of linesOf(text)) {
    if (!current) {
      if (isMarker(line, "<")) {
        if (clean) segments.push({ kind: "text", text: clean });
        clean = "";
        current = { part: "top", top: "", base: null, bottom: "" };
      } else if (isMarker(line, "=") || isMarker(line, ">") || isMarker(line, "|")) {
        return null;
      } else {
        clean += line;
      }
      continue;
    }
    if (isMarker(line, "|") && current.part === "top") {
      current.part = "base";
      current.base = "";
    } else if (isMarker(line, "=") && current.part !== "bottom") {
      current.part = "bottom";
    } else if (isMarker(line, ">") && current.part === "bottom") {
      const { top, base, bottom } = current;
      segments.push({ kind: "conflict", mine: theirsFirst ? bottom : top, theirs: theirsFirst ? top : bottom, base });
      current = null;
    } else if (isMarker(line, "<")) {
      // Conflicts inside conflicts: leave them to a merge tool.
      return null;
    } else if (current.part === "top") {
      current.top += line;
    } else if (current.part === "base") {
      current.base += line;
    } else {
      current.bottom += line;
    }
  }
  if (current) return null;
  if (clean) segments.push({ kind: "text", text: clean });
  return segments;
}

export function conflictsIn(segments: Segment[]): Conflict[] {
  return segments.filter((segment): segment is Conflict => segment.kind === "conflict");
}

/** Every line of both sides, mine first. */
export function takeBoth(conflict: Conflict): Choice {
  const all = (side: Side) => linesOf(conflict[side]).map((_, line) => line);
  return tidy(conflict, all("mine"), all("theirs"), "mine")!;
}

/** Which lines of `side` are in `choice`. Text written by hand has none of either. */
export function chosenLines(conflict: Conflict, choice: Choice | undefined, side: Side): number[] {
  if (choice?.kind === "lines") return choice[side];
  if (choice?.kind === "side" && choice.side === side) return linesOf(conflict[side]).map((_, line) => line);
  return [];
}

/** `choice` with a line of one side added or taken out: nothing chosen once there are none. */
export function toggleLine(conflict: Conflict, choice: Choice | undefined, side: Side, line: number): Choice | undefined {
  const lines = chosenLines(conflict, choice, side);
  const changed = lines.includes(line) ? lines.filter((chosen) => chosen !== line) : [...lines, line].sort((a, b) => a - b);
  const rest = chosenLines(conflict, choice, other(side));
  return tidy(conflict, side === "mine" ? changed : rest, side === "mine" ? rest : changed, choice?.kind === "lines" ? choice.first : "mine");
}

/** The lines chosen, as the simplest choice: a whole side alone is that side. */
function tidy(conflict: Conflict, mine: number[], theirs: number[], first: Side): Choice | undefined {
  if (mine.length === 0 && theirs.length === 0) return undefined;
  if (theirs.length === 0 && mine.length === linesOf(conflict.mine).length) return { kind: "side", side: "mine" };
  if (mine.length === 0 && theirs.length === linesOf(conflict.theirs).length) return { kind: "side", side: "theirs" };
  return { kind: "lines", mine, theirs, first };
}

/** Whether `choice` has lines of both sides, so either can come first. */
export function hasBothSides(choice: Choice | undefined): choice is Choice & { kind: "lines" } {
  return choice?.kind === "lines" && choice.mine.length > 0 && choice.theirs.length > 0;
}

/** Whether `choice` is every line of both sides. */
export function isBoth(conflict: Conflict, choice: Choice | undefined): boolean {
  return choice?.kind === "lines" && SIDES.every((side) => choice[side].length === linesOf(conflict[side]).length);
}

/** The same lines, with the other side's first. */
export const swapOrder = (choice: Choice): Choice => (choice.kind === "lines" ? { ...choice, first: other(choice.first) } : choice);

/** `first` then `second`, on separate lines even when `first` has no line ending. */
function join(first: string, second: string): string {
  if (!first || !second || first.endsWith("\n")) return first + second;
  return `${first}${second.includes("\r\n") ? "\r\n" : "\n"}${second}`;
}

/** What a conflict becomes with `choice`. */
export function resolveConflict(conflict: Conflict, choice: Choice): string {
  if (choice.kind === "text") return choice.text;
  if (choice.kind === "side") return conflict[choice.side];
  const chosen = (side: Side) => {
    const lines = linesOf(conflict[side]);
    return choice[side].map((line) => lines[line]).join("");
  };
  return join(chosen(choice.first), chosen(other(choice.first)));
}

/** The whole file with each conflict resolved, or null while some aren't. */
export function resolvedText(segments: Segment[], choices: (Choice | undefined)[]): string | null {
  let text = "";
  let index = 0;
  for (const segment of segments) {
    if (segment.kind === "text") {
      text += segment.text;
      continue;
    }
    const choice = choices[index++];
    if (choice === undefined) return null;
    text += resolveConflict(segment, choice);
  }
  return text;
}
