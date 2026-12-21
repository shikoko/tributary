import { describe, expect, it } from "vitest";
import english from "./locales/en.json";
import { wordedTwoWays } from "./sameWords";
import twoWays from "./twoWays.json";

// Every language's file but English's, by its code.
const files = import.meta.glob<Record<string, unknown>>(["./locales/*.json", "!./locales/en.json"], { eager: true, import: "default" });
const translations = Object.entries(files).map(([path, messages]) => [path.replace(/^.*\//, "").replace(/\.json$/, ""), messages] as const);

/** Why each language words a phrase two ways, by its English (null: listed when this check came in, not looked at yet). */
const listed: Record<string, Record<string, string | null>> = twoWays;

describe("wordedTwoWays", () => {
  const source = { "a.stash": "Stash", "b.stash": "Stash", "c.commit": "Commit", "d.files_one": "{count} file", "d.files_other": "{count} files", "e.files_one": "{count} file", "e.files_other": "{count} files" };

  it("finds nothing when a phrase reads the same under each key", () => {
    expect(wordedTwoWays(source, { "a.stash": "Remise", "b.stash": "Remise", "c.commit": "Commit" })).toEqual([]);
  });

  it("lists a phrase worded two ways, with the keys of each wording", () => {
    expect(wordedTwoWays(source, { "a.stash": "Remise", "b.stash": "Remiser" })).toEqual([
      {
        english: "Stash",
        wordings: [
          { text: "Remise", keys: ["a.stash"] },
          { text: "Remiser", keys: ["b.stash"] },
        ],
      },
    ]);
  });

  it("leaves out keys the language doesn't have yet, or has empty", () => {
    expect(wordedTwoWays(source, { "a.stash": "Remise" })).toEqual([]);
    expect(wordedTwoWays(source, { "a.stash": "Remise", "b.stash": "" })).toEqual([]);
  });

  it("compares a plural phrase's forms together, in plural order", () => {
    const same = { "d.files_other": "{count} файла", "d.files_one": "{count} файл", "e.files_one": "{count} файл", "e.files_other": "{count} файла" };
    expect(wordedTwoWays(source, same)).toEqual([]);
    const found = wordedTwoWays(source, { ...same, "e.files_other": "{count} файлов" });
    expect(found.map((each) => each.english)).toEqual(["{count} file | {count} files"]);
    expect(found[0].wordings.map((wording) => wording.text)).toEqual(["{count} файл | {count} файла", "{count} файл | {count} файлов"]);
  });

  it("doesn't take phrases that differ in English, even only in case, for the same one", () => {
    expect(wordedTwoWays({ "a.x": "Merged", "b.x": "merged" }, { "a.x": "Fusionnée", "b.x": "fusionnés" })).toEqual([]);
  });
});

describe("each language's file", () => {
  it("has its own list in twoWays.json, and twoWays.json lists no other language", () => {
    expect(Object.keys(listed).sort()).toEqual(translations.map(([code]) => code).sort());
  });

  // One test per language: phrases worded two ways that twoWays.json doesn't list, and ones it lists that aren't any more.
  for (const [code, messages] of translations) {
    it(`${code} words a phrase the same under each of its keys, or twoWays.json says why it can't`, () => {
      const found = wordedTwoWays(english, messages);
      const own = listed[code] ?? {};
      const unlisted = found
        .filter((each) => !(each.english in own))
        .map((each) => `${JSON.stringify(each.english)}: ${each.wordings.map((wording) => `${JSON.stringify(wording.text)} (${wording.keys.join(", ")})`).join(" or ")}`);
      const stale = Object.keys(own)
        .filter((phrase) => !found.some((each) => each.english === phrase))
        .map((phrase) => `${JSON.stringify(phrase)} reads the same everywhere now: take it out of twoWays.json`);
      expect([...unlisted, ...stale]).toEqual([]);
    });
  }

  it("gives each reason in twoWays.json in words, or null while it's not looked at yet", () => {
    for (const [code, phrases] of Object.entries(listed)) {
      for (const [phrase, why] of Object.entries(phrases)) expect(why === null || why.trim().length > 0, `${code}: ${phrase}`).toBe(true);
    }
  });
});
