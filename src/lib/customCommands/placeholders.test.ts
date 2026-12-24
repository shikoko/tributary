import { describe, expect, it } from "vitest";
import { fill, renamePlaceholder, suggestPlaceholder, missingValue, placeholdersOf, prepare, valueParts } from "../customCommands";
import { command, values } from "../../test/customCommands";

describe("placeholders", () => {
  it("finds the values a command uses, what it asks for, and what Tributary doesn't know", () => {
    const found = placeholdersOf(command({ program: "{folder}/tools/release.sh", args: ["{sha}", "{ask:Version}", "--to={remote}", "{ask:Version}", "{ask}", "{bogus}", "{sha:short}"] }));
    expect([...found.uses].sort()).toEqual(["folder", "remote", "sha"]);
    // The same label asked once; {ask} on its own asks for a "Value".
    expect(found.asks).toEqual(["Version", "Value"]);
    expect(found.unknown).toEqual(["{bogus}", "{sha:short}"]);
  });

  it("takes doubled braces as braces, not placeholders", () => {
    const found = placeholdersOf(command({ args: ["{{branch}}", "--format={{.Name}}"] }));
    expect(found.uses.size).toBe(0);
    expect(found.unknown).toEqual([]);
    expect(fill("{{branch}} is {branch}", values())).toBe("{branch} is feature/export");
  });

  it("fills in each value, in the middle of an argument too", () => {
    expect(fill("--branch={branch}", values())).toBe("--branch=feature/export");
    expect(fill("{repository}@{sha}", values())).toBe("notebook@8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f");
    expect(fill("{folder}/build", values())).toBe("/work/notebook/build");
    expect(fill("v{ask:Version}", values({ asked: { Version: "1.4.0" } }))).toBe("v1.4.0");
    // Not known, so left as it is.
    expect(fill("{bogus}", values())).toBe("{bogus}");
  });

  it("shows what's missing as it's told to", () => {
    expect(fill("{branch} {ask:Version}", values({ branch: null }))).toBe("{branch} {ask:Version}");
    expect(fill("{branch} {ask:Version}", values({ branch: null }), () => "")).toBe(" ");
  });
});

describe("running one", () => {
  it("passes each argument whole: a value with spaces or a shell's characters stays one argument", () => {
    const run = prepare(command({ args: ["staging", "{branch}", "{ask:Note}"] }), values({ branch: "fix/a b;rm -rf ~", asked: { Note: "it's $HOME | `x`" } }));
    expect(run).toEqual({ program: "./tools/deploy.sh", args: ["staging", "fix/a b;rm -rf ~", "it's $HOME | `x`"] });
  });

  it("trims the program, not the arguments", () => {
    expect(prepare(command({ program: "  ./tools/deploy.sh ", args: [" padded "] }), values())).toEqual({ program: "./tools/deploy.sh", args: [" padded "] });
  });

  it("says which value is missing", () => {
    expect(missingValue(command(), values({ branch: null }))).toBe("Needs a branch checked out");
    expect(missingValue(command({ args: ["{remote}"] }), values({ remote: null }))).toBe("Needs a remote");
    expect(missingValue(command({ args: ["{sha}"] }), values({ sha: null }))).toBe("Needs a commit");
    expect(missingValue(command({ args: ["{folder}", "{repository}", "{ask:Version}"] }), values({ sha: null, branch: null, remote: null }))).toBeNull();
  });
});

describe("a value Tributary doesn't know", () => {
  it("is matched to the one most likely meant", () => {
    for (const name of ["repoPath", "repo_path", "REPO-PATH", "path", "cwd", "workdir", "projectDir"]) expect(suggestPlaceholder(name), name).toBe("folder");
    for (const name of ["commit", "hash", "commitHash", "rev"]) expect(suggestPlaceholder(name), name).toBe("sha");
    for (const name of ["branchName", "branch_name", "ref", "currentBranch"]) expect(suggestPlaceholder(name), name).toBe("branch");
    for (const name of ["remoteUrl", "url", "origin"]) expect(suggestPlaceholder(name), name).toBe("remote");
    for (const name of ["repo", "repoName", "project"]) expect(suggestPlaceholder(name), name).toBe("repository");
  });

  it("is matched when a letter or two slipped", () => {
    expect(suggestPlaceholder("brnach")).toBe("branch");
    expect(suggestPlaceholder("foldr")).toBe("folder");
    expect(suggestPlaceholder("Branches")).toBe("branch");
    expect(suggestPlaceholder("shaa")).toBe("sha");
    expect(suggestPlaceholder("repositry")).toBe("repository");
  });

  it("isn't matched to anything when nothing is close", () => {
    expect(suggestPlaceholder("version")).toBeNull();
    expect(suggestPlaceholder("HOME")).toBeNull();
    expect(suggestPlaceholder("x")).toBeNull();
  });

  it("is found with other characters in its name, and can be changed to the right one everywhere", () => {
    expect(placeholdersOf(command({ args: ["{repo_path}/x", "{repo.path}", "{ask:Version}"] })).unknown).toEqual(["{repo_path}", "{repo.path}"]);
    expect(renamePlaceholder("{repoPath}\\Feast.uproject {repoPath} {{repoPath}} {repoPath:x}", "repoPath", "folder")).toBe("{folder}\\Feast.uproject {folder} {{repoPath}} {repoPath:x}");
    // Left as typed when it's run.
    expect(fill("{repo_path}", values())).toBe("{repo_path}");
  });
});

describe("its values among what's typed", () => {
  it("are picked out of an argument, the ones Tributary knows only", () => {
    expect(valueParts("{folder}\\Feast.uproject")).toEqual([
      { text: "{folder}", value: true },
      { text: "\\Feast.uproject", value: false },
    ]);
    expect(valueParts("--branch={branch}@{sha}")).toEqual([
      { text: "--branch=", value: false },
      { text: "{branch}", value: true },
      { text: "@", value: false },
      { text: "{sha}", value: true },
    ]);
    expect(valueParts("v{ask:Version}")).toEqual([
      { text: "v", value: false },
      { text: "{ask:Version}", value: true },
    ]);
    // One it doesn't know, a label on one that takes none, and a brace written twice are typed text.
    expect(valueParts("{repoPath}/{folder:x}/{{x}}")).toEqual([{ text: "{repoPath}/{folder:x}/{{x}}", value: false }]);
    expect(valueParts("-game")).toEqual([{ text: "-game", value: false }]);
    expect(valueParts("")).toEqual([]);
  });
});
