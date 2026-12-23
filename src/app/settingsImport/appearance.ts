// The themes and the colours of an import. They're kept together, in one setting, but are two
// kinds on the page: the themes you made there are added to the ones here, and what's chosen
// in Settings → Appearance there takes the place of what's chosen here.
import { t } from "../../i18n";
import { effectiveTheme, normalizeAppearance, type Appearance, type Theme } from "../../lib/appearance";
import { LANE_PALETTE_LABELS } from "../../lib/palettes";
import { accentsOf, builtIn, isBuiltIn } from "../../lib/themes/builtIn";
import { accentIn } from "../../lib/themes/change";
import { ownTheme, startOf, themeFor } from "../../lib/themes/look";
import { mergeThemes } from "../../lib/themes/merge";
import { isObject, names, onOff, said, same, type Added, type Change } from "./setting";

const SLOTS = [
  { slot: "lightTheme", kind: "light", label: t("themes.whenYourSystemIsLight") },
  { slot: "darkTheme", kind: "dark", label: t("themes.whenYourSystemIsDark") },
] as const;

const themeName = (appearance: Appearance, id: string) => (isBuiltIn(id) ? builtIn(id).name : ownTheme(appearance, id)?.name || t("themes.yourTheme"));

export interface LookPlan {
  /** The themes that are new here. */
  added: Added[];
  /** What changes in Settings → Appearance (when it's imported). */
  changes: Change[];
  /** The appearance settings as they are, and with what's ticked imported. */
  before: Appearance;
  after: Appearance;
  /** All of it imported: what the pictures of the new themes are drawn from. */
  whole: Appearance;
}

/** What importing `there` (the file's appearance settings) does to `stored` (the ones here), with those of the two kinds that are ticked. */
export function planLook(stored: unknown, there: unknown, on: { themes: boolean; appearance: boolean }, systemDark: boolean): LookPlan {
  const before = normalizeAppearance(isObject(stored) ? stored : null);
  if (!isObject(there)) return { added: [], changes: [], before, after: before, whole: before };
  const file = normalizeAppearance(there);
  const { themes, ids } = mergeThemes(before.ownThemes, file.ownThemes);
  const isNew = (id: string) => !ownTheme(before, id);

  const imported = (withThemes: boolean, withLook: boolean): Appearance => {
    const next: Appearance = { ...before };
    if (withLook) {
      // Only what the file has: one from an older version leaves the rest alone.
      for (const part of Object.keys(file) as (keyof Appearance)[]) if (part in there) Object.assign(next, { [part]: file[part] });
    }
    // Which of a theme's colours are set aside goes with what's chosen in Settings.
    next.ownThemes = themes.flatMap((theme) => {
      if (!isNew(theme.id)) return [withLook ? theme : ownTheme(before, theme.id)!];
      return withThemes ? [withLook ? theme : { ...theme, aside: [] }] : [];
    });
    for (const { slot } of SLOTS) {
      const id = ids.get(next[slot]) ?? next[slot];
      if (withLook && slot in there) next[slot] = isBuiltIn(id) || ownTheme(next, id) ? id : before[slot];
    }
    return normalizeAppearance(next);
  };

  // What Appearance would change is said whether it's ticked or not.
  const looks = imported(on.themes, true);
  const whole = imported(true, true);
  const left = SLOTS.filter(({ slot }) => looks[slot] !== whole[slot]).map(({ slot, kind, label }) => ({
    label: whole.theme === kind ? t("appearanceRows.theme") : label,
    stays: t("settingsImport.nameIsntImportedSoThemeStays", { name: themeName(whole, whole[slot]), theme: themeName(before, before[slot]) }),
  }));
  return {
    added: themes.filter((theme) => isNew(theme.id)).map(({ id }) => ({ id, name: themeName(whole, id) })),
    changes: [...describeLook(before, looks, systemDark), ...left],
    before,
    after: on.themes || on.appearance ? imported(on.themes, on.appearance) : before,
    whole,
  };
}

/** A colour's name (Azure, Peach), or its code. */
function accentName(appearance: Appearance, theme: Theme): string {
  const colour = accentIn(appearance, theme);
  return accentsOf(startOf(appearance, theme)).find((accent) => accent.color === colour)?.name ?? colour;
}

const lanesName = ({ lanes }: Appearance) => (lanes === "custom" ? t("appearanceRows.yourOwn") : lanes === "vivid" ? t("appearanceRows.theThemes2") : LANE_PALETTE_LABELS[lanes]);
const branchWay = { own: t("branchColourRows.eachItsOwnColour"), kinds: t("branchColourRows.byKindOfBranch") };
const nodes = { authors: t("appearanceRows.theirAuthorsPictures"), dots: t("appearanceRows.dots") };
const ciDots = { beside: t("appearanceRows.beside"), ringed: t("appearanceRows.ringed"), halo: t("appearanceRows.halo"), filled: t("appearanceRows.filled") };
const curves = { mixed: t("appearanceRows.mixed"), round: t("appearanceRows.round"), smooth: t("appearanceRows.smooth"), tight: t("appearanceRows.tight"), sweep: t("appearanceRows.sweep") };
const lines = { "green-red": t("appearanceRows.greenAndRed"), "blue-orange": t("appearanceRows.blueAndOrange") };

/** What's different between two appearance settings, in Settings' words and its order. */
export function describeLook(from: Appearance, to: Appearance, systemDark: boolean): Change[] {
  const [now, next] = [from, to].map((appearance) => effectiveTheme(appearance.theme, systemDark));
  const themeOf = (appearance: Appearance) => (appearance.theme === "system" ? t("themes.followTheSystem") : themeName(appearance, themeFor(appearance, appearance.theme)));
  const chosen = (appearance: Appearance) => (appearance.theme === "system" ? "system" : themeFor(appearance, appearance.theme));
  const changes: Change[] = [];
  if (chosen(from) !== chosen(to)) changes.push({ label: t("appearanceRows.theme"), from: themeOf(from), to: themeOf(to) });
  for (const { slot, kind, label } of SLOTS) {
    // The one in use after it is said above.
    if (from[slot] !== to[slot] && to.theme !== kind) changes.push({ label, from: themeName(from, from[slot]), to: themeName(to, to[slot]) });
  }
  const accents = { from: accentIn(from, now), to: accentIn(to, next) };
  if (accents.from !== accents.to) changes.push({ label: t("appearanceRows.accentColour"), from: accentName(from, now), to: accentName(to, next), colours: accents });
  else if (from.accent !== to.accent || !same(from.accents, to.accents)) changes.push({ label: t("settingsImport.otherThemesAccents") });

  const colour = (label: string, was: string | null, is: string | null): Change[] => (was === is ? [] : [{ label, from: was ?? t("appearanceRows.theThemes2"), to: is ?? t("appearanceRows.theThemes2"), colours: { from: was ?? "", to: is ?? "" } }]);
  const unsaid = (label: string, was: unknown, is: unknown): Change[] => (same(was, is) ? [] : [{ label }]);
  changes.push(
    ...said(t("common.branchColours"), branchWay[from.branchColours], branchWay[to.branchColours]),
    ...said(t("appearanceRows.mainBranch"), names(from.mainNames), names(to.mainNames)),
    ...colour(t("appearanceRows.mainsColour"), from.mainColour, to.mainColour),
    ...said(t("appearanceRows.otherBranches"), lanesName(from), lanesName(to)),
    ...unsaid(t("appearanceRows.yourGraphColours"), from.customLanes, to.customLanes),
    ...unsaid(t("appearanceRows.kindsOfBranches"), from.kinds, to.kinds),
    ...colour(t("branchColourRows.everythingElsesColour"), from.otherColour, to.otherColour),
    ...said(t("appearanceRows.shades"), onOff(from.shades), onOff(to.shades)),
    ...said(t("appearanceRows.commitsOnTheGraph"), nodes[from.nodes], nodes[to.nodes]),
    ...said(t("appearanceRows.checksOnDots"), ciDots[from.ciDots], ciDots[to.ciDots]),
    ...said(t("appearanceRows.graphLineBends"), curves[from.curves], curves[to.curves]),
    ...said(t("appearanceRows.addedAndRemovedLines"), lines[from.diffColors], lines[to.diffColors]),
    ...unsaid(t("appearanceRows.checksColours"), from.checkColors, to.checkColors),
  );
  return changes;
}
