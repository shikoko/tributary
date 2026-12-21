import { describe, expect, it } from "vitest";

// The interface's source, as text (this file left out: it names the comment it looks for).
const sources = import.meta.glob<string>(["../**/*.ts", "../**/*.tsx", "!./lintExceptions.test.ts"], { eager: true, query: "?raw", import: "default" });

/**
 * Lint warnings turned off without a reason: "file:line rule". Each `eslint-disable` needs a
 * comment of its own on the line above, saying why the rule doesn't fit there (for an
 * effect's dependencies, what stands for what it leaves out, or when it's meant to run).
 */
function unexplained(path: string, text: string): string[] {
  const lines = text.split("\n");
  const found: string[] = [];
  lines.forEach((line, index) => {
    const turnedOff = /\/\/\s*eslint-disable(?:-next-line|-line)?\s+(\S+)/.exec(line) ?? /\/\*\s*eslint-disable(?:-next-line)?\s+([^*\s]+)/.exec(line);
    if (!turnedOff) return;
    const above = lines[index - 1]?.trim() ?? "";
    const why = above.startsWith("//") && !above.includes("eslint-disable") && above.replace(/^\/\/\s*/, "").length > 0;
    if (!why) found.push(`${path.replace(/^\.\.\//, "src/")}:${index + 1} ${turnedOff[1]}`);
  });
  return found;
}

describe("lint warnings turned off", () => {
  it("each say why, on the line above", () => {
    const found = Object.entries(sources).flatMap(([path, text]) => unexplained(path, text));
    expect(found).toEqual([]);
  });

  it("are found without a reason above them, and not with one", () => {
    const rule = "react-hooks/exhaustive-deps";
    const bare = ["  useEffect(() => {", "    load();", `    // eslint-disable-next-line ${rule}`, "  }, [path]);"].join("\n");
    expect(unexplained("../components/Thing.tsx", bare)).toEqual([`src/components/Thing.tsx:3 ${rule}`]);
    const said = ["    // Once, when it opens.", `    // eslint-disable-next-line ${rule}`, "  }, []);"].join("\n");
    expect(unexplained("../components/Thing.tsx", said)).toEqual([]);
    // Two in a row: the second has no reason of its own.
    const twice = ["    // Once.", `    // eslint-disable-next-line ${rule}`, `    // eslint-disable-next-line ${rule}`].join("\n");
    expect(unexplained("../a.ts", twice)).toEqual([`src/a.ts:3 ${rule}`]);
  });
});
