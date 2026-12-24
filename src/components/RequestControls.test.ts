import { describe, expect, it } from "vitest";
import { reviewerNames } from "./RequestControls";

describe("reviewerNames", () => {
  it("splits by spaces or commas on GitHub, GitLab and Forgejo servers", () => {
    expect(reviewerNames("github", " maya, @studio/art  theo ")).toEqual(["maya", "@studio/art", "theo"]);
    expect(reviewerNames("gitlab", "maya\ntheo")).toEqual(["maya", "theo"]);
    expect(reviewerNames("forgejo", "theo, @studio/artists")).toEqual(["theo", "@studio/artists"]);
  });

  it("splits by commas only on Bitbucket, whose names have spaces", () => {
    expect(reviewerNames("bitbucket", "Maya Chen, theo ,, ")).toEqual(["Maya Chen", "theo"]);
  });
});
