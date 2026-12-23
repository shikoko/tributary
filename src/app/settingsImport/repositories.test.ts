import { describe, expect, it } from "vitest";
import { planRepositories } from "./repositories";

const plan = (file: Record<string, unknown>, stored: Record<string, unknown> = {}, repositories = ["C:\\Projects\\feast", "C:\\Projects\\notes"]) => {
  const { changes, writes } = planRepositories(new Map(Object.entries(file)), (key) => stored[key], repositories);
  return { said: changes.map(({ label, to }) => `${label}: ${to}`), writes: Object.fromEntries(writes) };
};

describe("each repository's settings, from another computer", () => {
  it("go to the repository with the same folder name here", () => {
    const pins = ["refs/heads/main"];
    expect(plan({ "pins:/Users/maya/feast": pins })).toEqual({ said: ["feast: Pinned branches"], writes: { "pins:C:\\Projects\\feast": pins } });
  });

  it("stay on the repository in the same folder, when there's one", () => {
    const repositories = ["/home/maya/other/feast", "/home/maya/feast"];
    expect(Object.keys(plan({ "pins:/home/maya/feast": ["a"] }, {}, repositories).writes)).toEqual(["pins:/home/maya/feast"]);
  });

  it("are kept for when a repository that isn't here is opened, in the folder it has there", () => {
    expect(plan({ "pins:/Users/maya/garden": ["a"], "protectedBranches:/Users/maya/garden": ["main"], "pins:/Users/maya/attic": ["b"] })).toEqual({
      said: ["Not opened here yet: attic and garden"],
      writes: { "pins:/Users/maya/garden": ["a"], "protectedBranches:/Users/maya/garden": ["main"], "pins:/Users/maya/attic": ["b"] },
    });
  });

  it("are said together, in a line for each repository", () => {
    const file = {
      "pins:/Users/maya/feast": ["a"],
      "visibility:/Users/maya/feast": { hidden: ["b"], solo: [] },
      "protectedBranches:/Users/maya/feast": ["main", "release"],
      "issueTracker:/Users/maya/feast": { kind: "custom", url: "https://issues.example.com/" },
      "issueTracker:/Users/maya/notes": "off",
    };
    expect(plan(file).said).toEqual(["feast: Pinned branches, hidden branches, protected branches and issue tracker", "notes: Issue tracker"]);
  });

  it("change nothing when they're the same here, or as they are to begin with", () => {
    const file = { "pins:/Users/maya/feast": ["a"], "visibility:/Users/maya/feast": { hidden: [], solo: [] }, "pins:/Users/maya/notes": [], "issueTracker:/Users/maya/notes": null, "protectedBranches:/Users/maya/notes": ["main", "master", "develop"] };
    expect(plan(file, { "pins:C:\\Projects\\feast": ["a"] })).toEqual({ said: [], writes: {} });
  });

  it("are left out when they're malformed, or something this version doesn't keep", () => {
    const file = { "pins:/Users/maya/feast": "main", "visibility:/Users/maya/feast": 3, "issueTracker:/Users/maya/feast": {}, "stars:/Users/maya/feast": 5, "pins:feast": ["a"], ":/Users/maya/feast": ["a"], pins: ["a"] };
    expect(plan(file)).toEqual({ said: [], writes: {} });
    // What's missing from the hidden branches is none.
    expect(plan({ "visibility:/Users/maya/feast": { hidden: ["a"], solo: 4 } }).writes).toEqual({ "visibility:C:\\Projects\\feast": { hidden: ["a"], solo: [] } });
  });
});
