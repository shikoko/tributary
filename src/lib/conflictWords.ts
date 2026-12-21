// What's different between the two sides of a conflict, word by word, to mark it.
import type { Segment } from "./wordDiff";

/** Words, runs of spaces, and signs one by one. */
const wordsOf = (line: string) => line.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];

/** Comparing more than this many pairs would take a moment: nothing is marked then. */
const MOST_PAIRS = 250_000;
/** With less of a line's text than this in common, its words aren't marked: it's another line. */
const LEAST_IN_COMMON = 0.3;

/** Which of `a` and `b` are in their longest common run, as places in each: `[at in a, at in b]`. */
function inCommon(a: string[], b: string[]): [number, number][] {
  if (a.length * b.length > MOST_PAIRS) return [];
  const width = b.length + 1;
  const longest = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      longest[i * width + j] = a[i] === b[j] ? longest[(i + 1) * width + j + 1] + 1 : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  let [i, j] = [0, 0];
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1]) i++;
    else j++;
  }
  return pairs;
}

const isBlank = (word: string) => word.trim() === "";

/**
 * `words` as pieces of a line: the ones not at `common` are different. Spaces are only with
 * different words on both sides of them, or when nothing but spaces is different (`spaces`).
 */
function segments(words: string[], common: Set<number>, spaces: boolean): Segment[] {
  const pieces: Segment[] = [];
  words.forEach((text, at) => {
    const between = at > 0 && at < words.length - 1 && !common.has(at - 1) && !common.has(at + 1);
    const changed = isBlank(text) && !spaces ? between : !common.has(at);
    const last = pieces[pieces.length - 1];
    if (last?.changed === changed) last.text += text;
    else pieces.push({ text, changed });
  });
  return pieces;
}

/** Two lines, with the words that differ between them marked; null when they have little in common. */
export function differingWords(mine: string, theirs: string): { mine: Segment[]; theirs: Segment[] } | null {
  const [a, b] = [wordsOf(mine), wordsOf(theirs)];
  const pairs = inCommon(a, b);
  const shared = pairs.reduce((sum, [at]) => sum + a[at].trim().length, 0);
  const longest = Math.max(mine.replace(/\s/g, "").length, theirs.replace(/\s/g, "").length);
  if (shared === 0 || shared < longest * LEAST_IN_COMMON) return null;
  const [inMine, inTheirs] = [new Set(pairs.map(([at]) => at)), new Set(pairs.map(([, at]) => at))];
  const spaces = a.every((word, at) => isBlank(word) || inMine.has(at)) && b.every((word, at) => isBlank(word) || inTheirs.has(at));
  return { mine: segments(a, inMine, spaces), theirs: segments(b, inTheirs, spaces) };
}

/**
 * For each line of the two sides, its words with the ones that differ marked. The lines both
 * have pair up; between those, the first left on one side goes with the first on the other,
 * and so on. Null for a line with nothing to compare, or that's another line altogether.
 */
export function markDifferences(mine: string[], theirs: string[]): { mine: (Segment[] | null)[]; theirs: (Segment[] | null)[] } {
  const marked = { mine: mine.map((): Segment[] | null => null), theirs: theirs.map((): Segment[] | null => null) };
  let [i, j] = [0, 0];
  for (const [nextMine, nextTheirs] of [...inCommon(mine, theirs), [mine.length, theirs.length]]) {
    for (; i < nextMine && j < nextTheirs; i++, j++) {
      const words = differingWords(mine[i], theirs[j]);
      if (words) [marked.mine[i], marked.theirs[j]] = [words.mine, words.theirs];
    }
    [i, j] = [nextMine + 1, nextTheirs + 1];
  }
  return marked;
}

/** The spaces and tabs every line starts with; lines with nothing else on them don't count. */
export function sharedIndent(lines: string[]): string {
  const indents = lines.filter((line) => line.trim() !== "").map((line) => /^[ \t]*/.exec(line)![0]);
  if (indents.length === 0) return "";
  let shared = indents[0];
  for (const indent of indents) while (!indent.startsWith(shared)) shared = shared.slice(0, -1);
  return shared;
}
