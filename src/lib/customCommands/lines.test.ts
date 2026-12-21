import { describe, expect, it } from "vitest";
import { commandLine, fromLine, joinLine, openQuote, programParts, programPlace, splitLine, shortLine, shown } from "../customCommands";

describe("one command line", () => {
  const BUILD = "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Build\\BatchFiles\\Build.bat";

  it("is split at spaces, as a terminal splits it", () => {
    expect(splitLine("./tools/deploy.sh staging {branch}")).toEqual(["./tools/deploy.sh", "staging", "{branch}"]);
    expect(splitLine("  npm   run   build  ")).toEqual(["npm", "run", "build"]);
    expect(splitLine("")).toEqual([]);
    expect(splitLine("   ")).toEqual([]);
  });

  it("keeps what's in quotes together, a Windows path's backslashes as they are", () => {
    expect(splitLine(`"${BUILD}" FeastEditor Win64 Development -Project={folder}\\Feast.uproject`)).toEqual([
      BUILD,
      "FeastEditor",
      "Win64",
      "Development",
      "-Project={folder}\\Feast.uproject",
    ]);
    expect(splitLine(`git commit -m 'a note' --author="Maya Chen"`)).toEqual(["git", "commit", "-m", "a note", "--author=Maya Chen"]);
    // The other quote inside, and an empty piece.
    expect(splitLine(`echo "it's" '"quoted"' ""`)).toEqual(["echo", "it's", '"quoted"', ""]);
    // A quote that isn't closed goes on to the end.
    expect(splitLine(`echo "two words`)).toEqual(["echo", "two words"]);
  });

  it("knows a quote that isn't closed", () => {
    expect(openQuote(`echo "two words`)).toBe(true);
    expect(openQuote(`echo it's`)).toBe(true);
    expect(openQuote(`echo "it's"`)).toBe(false);
    expect(openQuote("echo plain")).toBe(false);
  });

  it("is written back so it reads the same, quoting only what needs it", () => {
    expect(shown("feature/export")).toBe("feature/export");
    expect(shown("C:\\Tools\\deploy.cmd")).toBe("C:\\Tools\\deploy.cmd");
    expect(shown("two words")).toBe('"two words"');
    expect(shown("it's")).toBe(`"it's"`);
    expect(shown('say "hi"')).toBe(`'say "hi"'`);
    expect(shown("")).toBe('""');
    expect(commandLine("git", ["log", "-1", "--format=%H %s"])).toBe('git log -1 "--format=%H %s"');
    for (const pieces of [
      [BUILD, "FeastEditor", "-Project={folder}\\Feast.uproject"],
      ["echo", "", " padded ", "it's", 'say "hi"', `both ' and "`, '"', "'", "a\tb"],
      ["wsl.exe", "-d", "Ubuntu-24.04", "--exec", "bash", "/home/fabio/taggle.sh", "."],
    ]) {
      expect(splitLine(joinLine(pieces))).toEqual(pieces);
    }
  });

  it("is read into the program and its arguments", () => {
    expect(fromLine(`"${BUILD}" FeastEditor Win64`)).toEqual({ program: BUILD, args: ["FeastEditor", "Win64"] });
    expect(fromLine("")).toEqual({ program: "", args: [] });
  });

  it("names a program by its file, and says where it is", () => {
    expect(programParts(BUILD)).toEqual({ name: "Build.bat", folder: "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Build\\BatchFiles" });
    expect(programParts("./tools/deploy.sh")).toEqual({ name: "deploy.sh", folder: "./tools" });
    expect(programParts("/deploy")).toEqual({ name: "deploy", folder: "/" });
    expect(programParts("npm")).toEqual({ name: "npm", folder: "" });
    expect(programPlace(BUILD)).toBe("path");
    expect(programPlace("/usr/local/bin/deploy")).toBe("path");
    expect(programPlace("~/bin/notify")).toBe("path");
    expect(programPlace("{folder}/tools/deploy.sh")).toBe("path");
    expect(programPlace("./tools/deploy.sh")).toBe("repository");
    expect(programPlace("tools\\build.cmd")).toBe("repository");
    expect(programPlace("npm")).toBe("search");
  });
});

describe("a long line in a menu", () => {
  const wsl = "wsl.exe -d Ubuntu-24.04 --cd C:\\sources\\release-buddy --exec bash /home/fabio/sources/git-tools/Taggle/taggle.sh . 06a39b1 --dry-run";

  it("stays whole when it fits", () => {
    expect(shortLine("./tools/deploy.sh staging feature/themes")).toBe("./tools/deploy.sh staging feature/themes");
    expect(shortLine("a".repeat(64))).toBe("a".repeat(64));
  });

  it("is cut in the middle, keeping the program and more of the end, where the values and options are", () => {
    expect(shortLine(wsl)).toBe("wsl.exe -d Ubuntu-24.04 … Taggle/taggle.sh . 06a39b1 --dry-run");
    expect(shortLine("./tools/tag-release.sh --repo notebook --branch feature/themes --commit 8000268 --notes docs/release-notes.md --dry-run")).toBe(
      "./tools/tag-release.sh … docs/release-notes.md --dry-run",
    );
  });

  it("is cut between arguments, or between a path's folders, not in a word", () => {
    for (const line of [wsl, `npm run check -- ${"word ".repeat(30)}--last`, `./run.sh ${"/very/long/path".repeat(8)} --fast`]) {
      const [head, tail] = shortLine(line).split(" … ");
      expect(line.startsWith(head)).toBe(true);
      expect(line.endsWith(tail)).toBe(true);
      const after = line[line.length - tail.length - 1];
      expect([" ", "/", "\\"]).toContain(after);
    }
  });

  it("is never longer than asked, even with no spaces to cut at", () => {
    for (const line of [wsl, "y".repeat(200), `${"z".repeat(100)} --last`]) {
      for (const max of [40, 64, 90]) expect(shortLine(line, max).length).toBeLessThanOrEqual(max);
    }
    expect(shortLine("y".repeat(200), 21)).toBe(`${"y".repeat(7)} … ${"y".repeat(11)}`);
  });
});
