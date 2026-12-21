// A phrase English has under more than one key should read the same under each in every
// language: "Uncommitted changes" in the list and in a working tree's details. Where a
// language needs two wordings (a noun in one place and a verb in another, or words that agree
// with what's around them), twoWays.json lists the phrase and says why. See locales/README.md.

const PLURAL_FORM = /^(.*)_(zero|one|two|few|many|other)$/;
const FORM_ORDER = ["zero", "one", "two", "few", "many", "other"];

/** A phrase English has under several keys, worded more than one way in a language. */
export interface TwoWays {
  /** English's words; a plural phrase's forms joined by " | ", as in "{count} file | {count} files". */
  english: string;
  /** Each wording, with the keys that have it. */
  wordings: { text: string; keys: string[] }[];
}

/** Each phrase's words, by key: a plural phrase under the part before `_one`, its forms joined. */
function phrases(messages: Record<string, unknown>): Map<string, string> {
  const forms = new Map<string, Map<string, string>>();
  for (const [key, text] of Object.entries(messages)) {
    if (typeof text !== "string" || text === "") continue;
    const form = PLURAL_FORM.exec(key);
    const name = form ? form[1] : key;
    const each = forms.get(name) ?? new Map<string, string>();
    each.set(form ? form[2] : "", text);
    forms.set(name, each);
  }
  const ordered = (each: Map<string, string>) => [...each].sort(([a], [b]) => FORM_ORDER.indexOf(a) - FORM_ORDER.indexOf(b)).map(([, text]) => text);
  return new Map([...forms].map(([name, each]) => [name, ordered(each).join(" | ")]));
}

/**
 * The phrases English has under more than one key that `messages` words more than one way.
 * Keys `messages` doesn't have yet are left out: the check for missing phrases lists those.
 */
export function wordedTwoWays(english: Record<string, string>, messages: Record<string, unknown>): TwoWays[] {
  const keysOf = new Map<string, string[]>();
  for (const [key, text] of phrases(english)) keysOf.set(text, [...(keysOf.get(text) ?? []), key]);
  const translated = phrases(messages);
  const found: TwoWays[] = [];
  for (const [text, keys] of keysOf) {
    if (keys.length < 2) continue;
    const wordings = new Map<string, string[]>();
    for (const key of keys) {
      const words = translated.get(key);
      if (words !== undefined) wordings.set(words, [...(wordings.get(words) ?? []), key]);
    }
    if (wordings.size > 1) found.push({ english: text, wordings: [...wordings].map(([words, keys]) => ({ text: words, keys })) });
  }
  return found;
}
