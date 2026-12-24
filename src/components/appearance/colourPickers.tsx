// Appearance's pickers for the accent colour, the checks' colours and the graph's lane colours.
import { CHECK_STATES, type Appearance, type CheckState, type LaneChoice, type LanePaletteName, type Theme } from "../../lib/appearance";
import { LANE_PALETTE_LABELS, LANE_PALETTES } from "../../lib/palettes";
import { lookFor, ownTheme, themeFor } from "../../lib/themes/look";
import type { AccentChoice } from "../../lib/themes/types";
import { CheckIcon, PlusIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import { arrowKeys } from "./arrowKeys";
import { HexField } from "./HexField";

/** The accents that go with the theme, and any colour you like (from the picker, or typed). */
export function AccentPicker({ value, accents, onChange }: { value: string; accents: AccentChoice[]; onChange: (value: string) => void }) {
  const custom = !accents.some((accent) => accent.color === value);
  return (
    <div className="accent-row">
      <div className="accent-picker" role="radiogroup" aria-label={t("appearanceRows.accentColour")} onKeyDown={arrowKeys}>
        {accents.map((accent) => {
          const chosen = accent.color === value;
          return (
            <button
              key={accent.color}
              role="radio"
              aria-checked={chosen}
              aria-label={accent.name}
              title={accent.name}
              tabIndex={chosen || (custom && accent === accents[0]) ? 0 : -1}
              className={`accent-swatch${chosen ? " chosen" : ""}`}
              style={{ background: t("appearanceRows.linearGradient135degColorEnd", { color: accent.color, end: accent.end }) }}
              onClick={() => onChange(accent.color)}
            >
              {chosen && <CheckIcon size={12} />}
            </button>
          );
        })}
        <label className={`accent-swatch accent-custom${custom ? " chosen" : ""}`} title={t("appearanceRows.pickAnyColour")} style={custom ? { background: value } : undefined}>
          <input type="color" value={value} aria-label={t("appearanceRows.pickAnyAccentColour")} onChange={(event) => onChange(event.target.value)} />
          {custom ? <CheckIcon size={12} /> : <PlusIcon size={12} />}
        </label>
      </div>
      <HexField value={value} onChange={onChange} label={t("appearanceRows.accentColourAsAHexCode")} />
    </div>
  );
}

const CHECK_NAMES: Record<CheckState, string> = { pending: t("common.running"), success: t("common.passed"), failure: t("common.failed") };

/**
 * The checks' colours, running, passed and failed: the theme's, or yours. Click one to pick
 * another; "The theme's" goes back to the theme's three.
 */
export function CheckColorsPicker({ appearance, theme, onChange }: { appearance: Appearance; theme: Theme; onChange: (value: Appearance["checkColors"]) => void }) {
  const value = appearance.checkColors;
  const { roles } = lookFor(appearance, theme);
  const own = CHECK_STATES.some((state) => value[state]);
  return (
    <div className="check-colors">
      {CHECK_STATES.map((state) => {
        const color = roles[`--check-${state}`];
        return (
          <label key={state} className="check-color" title={t("appearanceRows.checkNamesColorValueClickTo", { CHECK_NAMES: CHECK_NAMES[state], color, value: value[state] ? "" : t("appearanceRows.theThemes") })}>
            <span className="check-color-swatch" style={{ background: color }}>
              <input
                type="color"
                value={color}
                aria-label={t("appearanceRows.checkNamesChecksColour", { CHECK_NAMES: CHECK_NAMES[state] })}
                onChange={(event) => onChange({ ...value, [state]: event.target.value })}
              />
            </span>
            <span className="check-color-name">{CHECK_NAMES[state]}</span>
          </label>
        );
      })}
      <Button kind="outline" size="small" disabled={!own} onClick={() => onChange({})}>
        {t("appearanceRows.theThemes2")}
      </Button>
    </div>
  );
}

/** The graph colours a theme comes with: Tributary's two have the vivid ones. */
function themesLanes(appearance: Appearance, theme: Theme) {
  const own = ownTheme(appearance, themeFor(appearance, theme));
  const ownThemes = own ? appearance.ownThemes.map((one) => (one === own ? { ...own, aside: [] } : one)) : appearance.ownThemes;
  return lookFor({ ...appearance, lanes: "vivid", ownThemes }, theme).lanes;
}

/** Each palette's colours, with the theme's own first. */
export const palettesFor = (appearance: Appearance, theme: Theme): { name: LanePaletteName; label: string; colors: string[] }[] => {
  const ofTributary = themeFor(appearance, theme).startsWith("tributary-");
  return (Object.keys(LANE_PALETTES) as LanePaletteName[]).map((name) => ({
    name,
    label: name === "vivid" && !ofTributary ? t("appearanceRows.theThemes2") : LANE_PALETTE_LABELS[name],
    colors: name === "vivid" ? themesLanes(appearance, theme) : LANE_PALETTES[name][theme],
  }));
};

/** A row of the lane colours, for each choice, and yours. */
export function LanePicker({ appearance, theme, onChange }: { appearance: Appearance; theme: Theme; onChange: (value: LaneChoice) => void }) {
  const value = appearance.lanes;
  const choices: { name: LaneChoice; label: string; colors: string[] }[] = [...palettesFor(appearance, theme), { name: "custom", label: t("appearanceRows.yourOwn"), colors: appearance.customLanes }];
  return (
    <div className="lane-picker" role="radiogroup" aria-label={t("appearanceRows.graphColours")} onKeyDown={arrowKeys}>
      {choices.map(({ name, label, colors }) => {
        return (
          <button
            key={name}
            role="radio"
            aria-checked={value === name}
            tabIndex={value === name ? 0 : -1}
            className={`lane-choice${value === name ? " chosen" : ""}`}
            onClick={() => onChange(name)}
          >
            <span className="lane-sample" aria-hidden>
              {colors.length > 0 ? colors.slice(0, 8).map((color, index) => <span key={`${color}-${index}`} style={{ background: color }} />) : <span className="lane-sample-empty">
                  <PlusIcon size={12} />
                </span>}
            </span>
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
