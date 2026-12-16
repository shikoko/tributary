import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BranchMove, CommitRow } from "../api";
import { MoveBranchDialog } from "./MoveBranchDialog";

const kit = { id: "a1b2c3d4e5f6", kind: "commit", summary: "Use the editor kit's faster rendering", parents: [], refs: [] } as unknown as CommitRow;
const staging = { id: "5e6f7a8b9c0d", kind: "commit", summary: "Point the test server at the staging data", parents: [], refs: [] } as unknown as CommitRow;

const check = (change: Partial<BranchMove> = {}): BranchMove => ({
  from: staging.id,
  forward: 2,
  back: 1,
  left: 1,
  push: { remote: "origin", name: "origin/testing", replaced: 0 },
  ...change,
});

function render(options: { check?: BranchMove; push?: boolean; protectedBranch?: boolean; from?: CommitRow | undefined } = {}): string {
  return renderToStaticMarkup(
    <MoveBranchDialog
      branch="testing"
      target={kit}
      from={"from" in options ? options.from : staging}
      push={options.push ?? false}
      check={options.check ?? check()}
      protectedBranch={options.protectedBranch ?? false}
      onCancel={() => {}}
      onMove={() => {}}
    />,
  );
}

/** The text a person reads, without the markup. */
function words(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .replace(/ ([.,])/g, "$1")
    .trim();
}

describe("asking before moving a branch", () => {
  it("says where it goes from, what's left on no branch, and that Undo puts it back", () => {
    const text = words(render());
    expect(text).toContain("Move testing?");
    expect(text).toContain("testing will point to a1b2c3d Use the editor kit's faster rendering instead of 5e6f7a8 Point the test server at the staging data.");
    expect(text).toContain("1 commit will no longer be on any branch. You can put it back with Undo.");
    expect(text).toContain("origin/testing stays where it is until you push testing.");
    expect(text).toContain("Your files don't change, as testing isn't checked out.");
    expect(text).toMatch(/Cancel Move testing$/);
  });

  it("counts several commits", () => {
    expect(words(render({ check: check({ left: 3 }) }))).toContain("3 commits will no longer be on any branch. You can put them back with Undo.");
  });

  it("warns with a red button when commits are lost", () => {
    expect(render()).toContain('class="danger-button"');
    expect(render({ check: check({ left: 0 }), protectedBranch: true })).not.toContain('class="danger-button"');
  });

  it("says where it's pushed, and what the force push takes off the remote branch", () => {
    const text = words(render({ push: true, check: check({ left: 0, push: { remote: "origin", name: "origin/testing", replaced: 2 } }) }));
    expect(text).toContain("and be pushed to origin.");
    expect(text).toContain("The force push takes 2 commits off origin/testing.");
    expect(text).not.toContain("stays where it is");
    expect(text).not.toContain("no longer be on any branch");
    expect(text).toMatch(/Cancel Move and push$/);
  });

  it("shows the commit's id when it isn't loaded", () => {
    expect(words(render({ from: undefined }))).toContain("instead of 5e6f7a8.");
  });

  it("doesn't mention a remote branch for one that has none", () => {
    expect(words(render({ check: check({ push: undefined }) }))).not.toContain("until you push");
  });

  it("needs a protected branch's name typed to go ahead", () => {
    const html = render({ protectedBranch: true });
    expect(html).toContain('placeholder="testing"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^]*Move testing/);
    expect(render()).not.toContain('placeholder="testing"');
  });
});
