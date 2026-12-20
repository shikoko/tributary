import { describe, expect, it } from "vitest";
import { braceAt, complete, dropIndex, folderRunsOn, insertValue, moveArgument, offersFor, runWith, slashAfterFolder, token } from "./commandSetup";
import { fromLine } from "./customCommands";

describe("a slash after {folder}", () => {
  it("is missing when a name comes right after it", () => {
    expect(folderRunsOn("py {folder}Docs\\checks\\build.py")).toBe(true);
    expect(folderRunsOn("{folder}tools/deploy.sh")).toBe(true);
    expect(folderRunsOn("-Project={folder}Feast.uproject")).toBe(true);
    expect(folderRunsOn("{folder}Ünicode")).toBe(true);
  });

  it("isn't when there's a slash, nothing, or something else after it", () => {
    expect(folderRunsOn("py {folder}\\Docs\\build.py {branch}")).toBe(false);
    expect(folderRunsOn("{folder}/tools/deploy.sh")).toBe(false);
    expect(folderRunsOn("code {folder}")).toBe(false);
    expect(folderRunsOn('"{folder}" --wait')).toBe(false);
    expect(folderRunsOn("{folder}.bak")).toBe(false);
    // Braces written twice are braces, not a value; other values can run on.
    expect(folderRunsOn("echo {{folder}}x")).toBe(false);
    expect(folderRunsOn("{repository}x {branch}y")).toBe(false);
  });

  it("is put in, the kind the rest of the path uses", () => {
    expect(slashAfterFolder("py {folder}Docs\\checks\\build.py {branch}", false)).toBe("py {folder}\\Docs\\checks\\build.py {branch}");
    expect(slashAfterFolder("{folder}tools/deploy.sh", true)).toBe("{folder}/tools/deploy.sh");
    // Each one, and none where there's one already.
    expect(slashAfterFolder("cp {folder}a {folder}/b {folder}c", false)).toBe("cp {folder}/a {folder}/b {folder}/c");
  });

  it("is this system's kind when the path has no other", () => {
    expect(slashAfterFolder("code {folder}Feast.uproject", true)).toBe("code {folder}\\Feast.uproject");
    expect(slashAfterFolder("code {folder}Feast.uproject", false)).toBe("code {folder}/Feast.uproject");
  });
});

describe("typing a {", () => {
  it("offers the values, the ones used most first, then Ask me", () => {
    expect(braceAt("./deploy.sh {", 13)).toEqual({ from: 12, typed: "" });
    expect(offersFor("")).toEqual(["folder", "branch", "sha", "remote", "repository", "ask"]);
  });

  it("offers the ones that start with what's typed after it", () => {
    expect(braceAt("-Project={fo", 12)).toEqual({ from: 9, typed: "fo" });
    expect(offersFor("fo")).toEqual(["folder"]);
    expect(offersFor("R")).toEqual(["remote", "repository"]);
    expect(offersFor("bogus")).toEqual([]);
  });

  it("offers nothing away from a {, after a closed one, or after a brace written twice", () => {
    expect(braceAt("./deploy.sh staging", 19)).toBeNull();
    expect(braceAt("{branch} ", 9)).toBeNull();
    expect(braceAt("--format={{", 11)).toBeNull();
    expect(braceAt("{fo lder", 8)).toBeNull();
    // Only up to the cursor counts.
    expect(braceAt("{folder} x", 3)).toEqual({ from: 0, typed: "fo" });
  });

  it("puts the value picked in place of what was typed, the cursor after it", () => {
    expect(complete("-Project={fo", 9, 12, "folder", "Value")).toEqual({ value: "-Project={folder}", select: [17, 17] });
    expect(complete("a { b", 2, 3, "sha", "Value")).toEqual({ value: "a {sha} b", select: [7, 7] });
  });

  it("replaces the rest of a value already there after the cursor", () => {
    expect(complete("{folder}/x", 0, 3, "folder", "Value").value).toBe("{folder}/x");
    expect(complete("{brnach}", 0, 3, "branch", "Value").value).toBe("{branch}");
  });

  it("selects Ask me's label, to type over", () => {
    const done = complete("v{as", 1, 4, "ask", "Value");
    expect(done.value).toBe("v{ask:Value}");
    expect(done.value.slice(...done.select)).toBe("Value");
  });
});

describe("a value's button", () => {
  it("writes the value in braces", () => {
    expect(token("branch", "Value")).toBe("{branch}");
    expect(token("ask", "Version")).toBe("{ask:Version}");
  });

  it("makes it an argument of its own after a finished one, on a command line", () => {
    expect(insertValue("./deploy.sh staging", 19, 19, "{branch}", true)).toEqual({ value: "./deploy.sh staging {branch}", select: [28, 28] });
    expect(insertValue("./deploy.sh ", 12, 12, "{branch}", true).value).toBe("./deploy.sh {branch}");
    expect(insertValue("", 0, 0, "{sha}", true)).toEqual({ value: "{sha}", select: [5, 5] });
    // After an argument in quotes.
    expect(insertValue('git show "--format=%H %s"', 25, 25, "{sha}", true).value).toBe('git show "--format=%H %s" {sha}');
    expect(insertValue("echo 'a b'", 10, 10, "{branch}", true).value).toBe("echo 'a b' {branch}");
  });

  it("makes it part of an argument that a value goes on from", () => {
    expect(insertValue("--branch=", 9, 9, "{branch}", true).value).toBe("--branch={branch}");
    expect(insertValue("{folder}/", 9, 9, "{repository}", true).value).toBe("{folder}/{repository}");
    expect(insertValue("-Project=", 9, 9, "{folder}", true).value).toBe("-Project={folder}");
    expect(insertValue("C:\\Games\\", 9, 9, "{repository}", true).value).toBe("C:\\Games\\{repository}");
    expect(insertValue("deploy v", 8, 8, "{ask:Version}", true).value).toBe("deploy v{ask:Version}");
    expect(insertValue('"', 1, 1, "{folder}", true).value).toBe('"{folder}');
    expect(insertValue('git log "--format=%H ', 21, 21, "{sha}", true).value).toBe('git log "--format=%H {sha}');
  });

  it("goes where the cursor is, in place of what's selected", () => {
    expect(insertValue("./deploy.sh main --force", 12, 16, "{branch}", true)).toEqual({ value: "./deploy.sh {branch} --force", select: [20, 20] });
  });

  it("is never spaced in a file or an address", () => {
    expect(insertValue("https://ci.example.com/tree", 27, 27, "{branch}", false).value).toBe("https://ci.example.com/tree{branch}");
  });

  it("selects Ask me's label, to type over", () => {
    const done = insertValue("./release.sh", 12, 12, "{ask:Value}", true);
    expect(done.value).toBe("./release.sh {ask:Value}");
    expect(done.value.slice(...done.select)).toBe("Value");
  });
});

describe("arguments one by one", () => {
  const args = ["{folder}\\Feast.uproject", "-game", "-log"];

  it("move one up or down, and leave them as they are for a place that isn't there", () => {
    expect(moveArgument(args, 2, 0)).toEqual(["-log", "{folder}\\Feast.uproject", "-game"]);
    expect(moveArgument(args, 0, 1)).toEqual(["-game", "{folder}\\Feast.uproject", "-log"]);
    expect(moveArgument(args, 0, 2)).toEqual(["-game", "-log", "{folder}\\Feast.uproject"]);
    expect(moveArgument(args, 1, 1)).toBe(args);
    expect(moveArgument(args, 0, -1)).toBe(args);
    expect(moveArgument(args, 2, 3)).toBe(args);
    expect(moveArgument(args, 5, 0)).toBe(args);
    // The list itself isn't changed.
    expect(args).toEqual(["{folder}\\Feast.uproject", "-game", "-log"]);
  });

  it("land a dragged one after every row whose middle it has passed", () => {
    const middles = [10, 40, 70];
    expect(dropIndex(middles, 0, 10)).toBe(0);
    expect(dropIndex(middles, 0, 39)).toBe(0);
    expect(dropIndex(middles, 0, 41)).toBe(1);
    expect(dropIndex(middles, 0, 90)).toBe(2);
    expect(dropIndex(middles, 2, 50)).toBe(2);
    expect(dropIndex(middles, 2, 35)).toBe(1);
    expect(dropIndex(middles, 2, 5)).toBe(0);
    expect(dropIndex(middles, 1, 40)).toBe(1);
  });
});

describe("running a file with the program that opens it", () => {
  it("puts the file first among the arguments, as it was typed", () => {
    const line = runWith("C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Binaries\\Win64\\UnrealEditor.exe", {
      program: " D:\\Projects\\feast-of-the-forgotten\\FeastOfTheForgotten.uproject ",
      args: ["-game"],
    });
    expect(line).toBe('"C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Binaries\\Win64\\UnrealEditor.exe" D:\\Projects\\feast-of-the-forgotten\\FeastOfTheForgotten.uproject -game');
    expect(fromLine(line)).toEqual({
      program: "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Binaries\\Win64\\UnrealEditor.exe",
      args: ["D:\\Projects\\feast-of-the-forgotten\\FeastOfTheForgotten.uproject", "-game"],
    });
    // A file with a space in its name stays one argument.
    expect(fromLine(runWith("open", { program: "{folder}/My Notes.txt", args: [] })).args).toEqual(["{folder}/My Notes.txt"]);
  });
});
