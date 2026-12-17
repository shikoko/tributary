import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MissingRequest } from "../app/useMissing";
import type { Selectable } from "../lib/picked";
import { MissingBanner } from "./MissingBanner";
import { SelectCommitsLink } from "./SelectCommitsLink";

const request = { from: { id: "s1", label: "stable" }, to: { id: "m1", label: "master" } } as MissingRequest;

const select = (ids: string[], notIn: string | null = null, merges = 0) => ({ ids, notIn, merges });

function render(options: { ids?: string[] | null; picked?: number; truncated?: boolean; error?: string | null; select?: Selectable } = {}): string {
  return renderToStaticMarkup(
    <MissingBanner
      request={request}
      ids={"ids" in options ? (options.ids ?? null) : ["m4", "m3", "m2"]}
      picked={options.picked ?? 0}
      truncated={options.truncated ?? false}
      error={options.error ?? null}
      select={options.select ?? select(["m4", "m3", "m2"])}
      onSelect={() => {}}
      onClose={() => {}}
    />,
  );
}

/** The text a person reads, without the markup. */
function words(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .replace(/ ([.,:…])/g, "$1")
    .trim();
}

describe("the banner over the commits a branch is missing", () => {
  it("says how many commits one branch has that the other doesn't, and offers to select them", () => {
    expect(words(render())).toBe("The 3 commits master has that stable doesn't. Select all 3 Close (Esc)");
    expect(words(render({ ids: ["m1"], select: select(["m1"]) }))).toBe("The 1 commit master has that stable doesn't. Close (Esc)");
  });

  it("says how many were cherry-picked across already, and selects the rest", () => {
    expect(words(render({ picked: 1, select: select(["m4", "m2"], "stable") }))).toBe("The 3 commits master has that stable doesn't. 1 of them was cherry-picked onto stable already. Select the 2 not in stable Close (Esc)");
    expect(words(render({ picked: 2, select: select(["m4"], "stable") }))).toContain("2 of them were cherry-picked onto stable already.");
  });

  it("says when there were too many to list them all", () => {
    expect(words(render({ truncated: true }))).toContain("The 3+ commits master has");
  });

  it("says while it's looking, when there are none, and when git fails", () => {
    expect(words(render({ ids: null, select: select([]) }))).toBe("Looking for the commits master has that stable doesn't… Close (Esc)");
    expect(words(render({ ids: [], select: select([]) }))).toBe("stable has every commit master has. Close (Esc)");
    expect(words(render({ error: "fatal: bad revision", select: select([]) }))).toBe("Couldn't list the commits master has that stable doesn't: fatal: bad revision Close (Esc)");
  });
});

describe("the link that selects the listed commits", () => {
  const link = (each: Selectable) => renderToStaticMarkup(<SelectCommitsLink select={each} onSelect={() => {}} />);

  it("only shows for two or more", () => {
    expect(link(select(["a"]))).toBe("");
    expect(link(select(["a"], "stable", 3))).toBe("");
    expect(words(link(select(["a", "b"])))).toBe("Select all 2");
    expect(link(select(["a", "b"]))).toContain('title="Select them, to cherry-pick or revert them together"');
  });

  it("says what it leaves out: those on the other branch already, or merges", () => {
    expect(words(link(select(["a", "b"], "stable")))).toBe("Select the 2 not in stable");
    expect(words(link(select(["a", "b"], null, 1)))).toBe("Select the 2 that aren't merges");
    expect(words(link(select(["a", "b"], "stable", 1)))).toBe("Select the 2 not in stable");
    expect(link(select(["a", "b"], "stable", 1))).toContain("Merge commits are left out.");
    expect(link(select(["a", "b"], "stable"))).not.toContain("Merge commits");
  });
});
