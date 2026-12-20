import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Selectable } from "../lib/picked";
import { SearchBanner } from "./SearchBanner";

interface Options {
  query?: string;
  found?: number | null;
  more?: boolean;
  list?: string[] | null;
  unmatched?: string[];
  within?: boolean;
  showingOnly?: boolean;
  select?: Selectable;
}

function render(options: Options = {}): string {
  return renderToStaticMarkup(
    <SearchBanner
      query={options.query ?? "BILL-142 BILL-150 BILL-163"}
      found={"found" in options ? (options.found ?? null) : 2}
      more={options.more ?? false}
      list={"list" in options ? (options.list ?? null) : ["BILL-142", "BILL-150", "BILL-163"]}
      unmatched={options.unmatched ?? []}
      within={options.within ?? false}
      onlyMatches={false}
      showingOnly={options.showingOnly ?? false}
      onOnlyMatches={() => {}}
      select={options.select ?? { ids: [], notIn: null, merges: 0 }}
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

describe("the search banner for a list of ids", () => {
  it("says how many commits mention the ids", () => {
    expect(words(render({ found: 3 }))).toMatch(/^3 commits mention the 3 IDs\. Only these commits/);
    expect(words(render({ found: 1, list: ["BILL-142", "BILL-150"] }))).toMatch(/^1 commit mentions the 2 IDs\./);
    expect(words(render({ found: 3, more: true }))).toMatch(/^3\+ commits mention/);
  });

  it("names the ids no commit mentions", () => {
    expect(words(render({ unmatched: ["BILL-163"] }))).toMatch(/^2 commits mention 2 of the 3 IDs\. BILL-163 isn't in any commit\./);
    expect(words(render({ found: 1, unmatched: ["BILL-150", "BILL-163"] }))).toMatch(/^1 commit mentions 1 of the 3 IDs\. BILL-150 and BILL-163 aren't in any commit\./);
  });

  it("names a few and counts the rest", () => {
    const list = ["A-1", "A-2", "A-3", "A-4", "A-5", "A-6", "A-7"];
    expect(words(render({ list, unmatched: list.slice(1) }))).toContain("A-2, A-3, A-4 and 3 more aren't in any commit.");
    expect(words(render({ list, unmatched: list.slice(3) }))).toContain("A-4, A-5, A-6 and A-7 aren't in any commit.");
  });

  it("says the ids aren't among the commits listed when the search keeps to a branch's missing ones", () => {
    expect(words(render({ unmatched: ["BILL-163"], within: true }))).toContain("BILL-163 isn't in any of these commits.");
  });

  it("says while it's looking, and when nothing mentions them", () => {
    expect(words(render({ found: null }))).toMatch(/^Looking for commits that mention any of the 3 IDs…/);
    expect(words(render({ found: 0, unmatched: ["BILL-142", "BILL-150", "BILL-163"] }))).toMatch(/^No commits mention any of the 3 IDs\. Only these commits/);
  });

  it("offers to select the matches, leaving out those picked already", () => {
    expect(words(render({ select: { ids: ["c3", "c2"], notIn: null, merges: 0 } }))).toMatch(/Select all 2 Close \(Esc\)$/);
    expect(words(render({ select: { ids: ["c3", "c2"], notIn: "stable", merges: 0 } }))).toMatch(/Select the 2 not in stable Close \(Esc\)$/);
    expect(words(render({ select: { ids: ["c3"], notIn: "stable", merges: 0 } }))).not.toContain("Select");
  });
});

describe("the search banner for text", () => {
  it("reads as before", () => {
    expect(words(render({ query: "totals", list: null, found: 2 }))).toMatch(/^2 commits match totals\./);
    expect(words(render({ query: "totals", list: null, found: 2, showingOnly: true }))).toMatch(/^Showing the 2 commits that match totals\./);
  });
});
