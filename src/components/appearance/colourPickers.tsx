// Appearance's pickers for the theme, the accent colour, the checks' colours and the graph's lane colours.
import { useEffect, useState, type KeyboardEvent } from "react";
import { ACCENTS, CHECK_DEFAULTS, CHECK_STATES, LANE_PALETTE_LABELS, LANE_PALETTES, parseHex, toHex, type CheckState, type LaneChoice, type LanePaletteName, type Theme, type ThemeChoice } from "../../lib/appearance";
import { CheckIcon, PlusIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "dark", label: t("appearanceRows.dark") },
  { value: "light", label: t("appearanceRows.light") },
  { value: "system", label: t("appearanceRows.sameAsTheSystem") },
];

/** Arrow keys move between a radio group's buttons, as in any radio group. */
export function arrowKeys(event: KeyboardEvent<HTMLElement>) {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = buttons[(index + step + buttons.length) % buttons.length];
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.click();
}

/** Dark, light or the system's, each with a small picture of the window in it. */
export function ThemePicker({ value, onChange }: { value: ThemeChoice; onChange: (value: ThemeChoice) => void }) {
  return (
    <div className="theme-picker" role="radiogroup" aria-label={t("appearanceRows.theme")} onKeyDown={arrowKeys}>
      {THEMES.map((theme) => (
        <button
          key={theme.value}
          role="radio"
          aria-checked={value === theme.value}
          tabIndex={value === theme.value ? 0 : -1}
          className={`theme-choice${value === theme.value ? " chosen" : ""}`}
          onClick={() => onChange(theme.value)}
        >
          <span className={`theme-sample ${theme.value}`} aria-hidden>
            <span className="theme-sample-sidebar" />
            <span className="theme-sample-rows">
              <span />
              <span />
              <span />
            </span>
          </span>
          <span className="theme-choice-label">{theme.value === "system" ? t("appearanceRows.system") : theme.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A colour typed as `#rrggbb` (or `rrggbb`, or `#rgb`): applied once it's a whole colour. */
function HexField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (text: string) => {
    const rgb = parseHex(text);
    if (rgb) onChange(toHex(rgb));
    else setDraft(value);
  };
  return (
    <input
      className="hex-field mono"
      value={draft}
      spellCheck={false}
      maxLength={7}
      aria-label={label}
      onChange={(event) => {
        setDraft(event.target.value);
        // Applied as soon as it's six digits, without waiting for Enter.
        if (/^#?[0-9a-f]{6}$/i.test(event.target.value.trim())) commit(event.target.value);
      }}
      onBlur={() => commit(draft)}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit(draft);
        if (event.key === "Escape" && draft !== value) {
          event.stopPropagation();
          setDraft(value);
        }
      }}
    />
  );
}

/** The accent colours, and any colour you like (from the picker, or typed). */
export function AccentPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const custom = !ACCENTS.some((accent) => accent.color === value);
  return (
    <div className="accent-row">
      <div className="accent-picker" role="radiogroup" aria-label={t("appearanceRows.accentColour")} onKeyDown={arrowKeys}>
        {ACCENTS.map((accent) => {
          const chosen = accent.color === value;
          return (
            <button
              key={accent.color}
              role="radio"
              aria-checked={chosen}
              aria-label={accent.name}
              title={accent.name}
              tabIndex={chosen || (custom && accent === ACCENTS[0]) ? 0 : -1}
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
export function CheckColorsPicker({
  value,
  theme,
  onChange,
}: {
  value: Partial<Record<CheckState, string>>;
  theme: Theme;
  onChange: (value: Partial<Record<CheckState, string>>) => void;
}) {
  const own = CHECK_STATES.some((state) => value[state]);
  return (
    <div className="check-colors">
      {CHECK_STATES.map((state) => {
        const color = value[state] ?? CHECK_DEFAULTS[theme][state];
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

/** A row of the lane colours, for each choice, and yours. */
export function LanePicker({ value, custom, theme, onChange }: { value: LaneChoice; custom: string[]; theme: Theme; onChange: (value: LaneChoice) => void }) {
  const choices: LaneChoice[] = [...(Object.keys(LANE_PALETTES) as LanePaletteName[]), "custom"];
  return (
    <div className="lane-picker" role="radiogroup" aria-label={t("appearanceRows.graphColours")} onKeyDown={arrowKeys}>
      {choices.map((name) => {
        const colors = name === "custom" ? custom : LANE_PALETTES[name][theme];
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
            <span>{name === "custom" ? t("appearanceRows.yourOwn") : LANE_PALETTE_LABELS[name]}</span>
          </button>
        );
      })}
    </div>
  );
}
