// The colours to choose from for the accent and the graph, which go with Tributary's own
// themes, and the CSS variables an accent sets.
import { t } from "../i18n";
import type { KindPreset, LanePaletteName, Theme } from "./appearance";
import { BLACK, hslToRgb, luminance, mix, parseHex, readable, rgbToHsl, toHex, WHITE, type Rgb } from "./colourMath";
import type { AccentChoice } from "./themes/types";

export const DEFAULT_ACCENT = "#1fb5ff";
/** Text on what's behind it, at least: 4.5 to 1 once the colour is rounded. */
const TEXT_CONTRAST = 4.55;
/** White on a button's fill, at least: 4.5 to 1 once it brightens by 8% when pointed at. */
export const FILL_CONTRAST = 5.2;
const DARK_TEXT: Rgb = [228, 231, 238];
const LIGHT_TEXT: Rgb = [27, 31, 38];
/** Their selected rows (--bg-selected). */
const DARK_SELECTED: Rgb = [37, 43, 56];
const LIGHT_SELECTED: Rgb = [225, 230, 239];

/**
 * Accent colours to pick from, with where their gradient ends, and a partner: a different
 * colour that goes with it, for a second thing shown beside the first (the file count under
 * a progress bar).
 */
export const ACCENTS: AccentChoice[] = [
  { name: t("appearance.azure"), color: "#1fb5ff", end: "#4d7cff", pair: "#a77bff" },
  { name: t("appearance.blue"), color: "#4d7cff", end: "#8a5cff", pair: "#19d7b4" },
  { name: t("appearance.violet"), color: "#a77bff", end: "#e65cff", pair: "#1fb5ff" },
  { name: t("appearance.pink"), color: "#ff4f9a", end: "#ff6a45", pair: "#1fb5ff" },
  { name: t("appearance.coral"), color: "#ff6a45", end: "#ff9a2e", pair: "#19c9b4" },
  { name: t("appearance.amber"), color: "#ffad1f", end: "#ff7a2e", pair: "#a77bff" },
  { name: t("appearance.green"), color: "#2fd07a", end: "#14b8a6", pair: "#4d7cff" },
  { name: t("appearance.teal"), color: "#19c9b4", end: "#1f9bff", pair: "#ff4f9a" },
  { name: t("appearance.graphite"), color: "#8e97a8", end: "#6c7486", pair: "#c9cfda" },
];

/**
 * The graph's lane colours, for each theme: distinct from their neighbours, and readable
 * on the background. "safe" is built on the Okabe–Ito colours, which people with the
 * common kinds of colour blindness can tell apart.
 */
export const LANE_PALETTES: Record<LanePaletteName, Record<Theme, string[]>> = {
  vivid: {
    dark: ["#1fb5ff", "#ff4f9a", "#8ce04a", "#ffad1f", "#a77bff", "#19d7b4", "#ff6a45", "#ffe24a", "#4d7cff", "#e65cff", "#36e07c", "#ff8e3c"],
    light: ["#0a8bd1", "#d72e79", "#4b931b", "#cf8300", "#7a4fe3", "#0b9a81", "#dc4b26", "#a88b00", "#2f5ee3", "#b33ccc", "#17984f", "#d4661a"],
  },
  soft: {
    dark: ["#7cc4e8", "#e895b8", "#a9cf88", "#e3bd78", "#b9a3e8", "#7fd1c0", "#e8a08a", "#ddd08a", "#8fa5e8", "#d49ae3", "#86d4a4", "#e8b088"],
    light: ["#4a8fb5", "#b5628a", "#6a934b", "#a7833d", "#7c68b3", "#4a978a", "#b36b56", "#958737", "#5770b3", "#9760a8", "#4a996b", "#b37d4c"],
  },
  safe: {
    dark: ["#56b4e9", "#e69f00", "#19b38a", "#f0e442", "#cc79a7", "#e8702a", "#3d93dc", "#a0a8b8"],
    light: ["#2a8cc6", "#c28600", "#009e73", "#9c8f00", "#b0588a", "#d55e00", "#0072b2", "#677083"],
  },
};

export const LANE_PALETTE_LABELS: Record<LanePaletteName, string> = {
  vivid: t("appearance.vivid"),
  soft: t("appearance.soft"),
  safe: t("appearance.colourBlindSafe"),
};

/** The theme's colours for the main branch, the kinds Tributary starts with, and everything else. */
export const BRANCH_COLOURS: Record<Theme, Record<"main" | KindPreset | "other", string>> = {
  dark: { main: "#ffad1f", features: "#1fb5ff", fixes: "#ff5a5f", releases: "#8ce04a", other: "#a77bff" },
  light: { main: "#cf8300", features: "#0a8bd1", fixes: "#d6333a", releases: "#4b931b", other: "#7a4fe3" },
};

/** Where an accent's gradient ends, and its partner: as `choices` have them, or worked out. */
export function partners(accent: string, choices: AccentChoice[]): [end: string, pair: string] {
  const preset = choices.find((entry) => entry.color === accent.toLowerCase());
  if (preset) return [preset.end, preset.pair];
  // The same colour turned a little towards blue-violet, and a third of the way round the colour wheel.
  const [h, s, l] = rgbToHsl(parseHex(accent) as Rgb);
  return [toHex(hslToRgb([(h + 25) % 360, s, l])), toHex(hslToRgb([(h + 120) % 360, s, l]))];
}

/** The accent's roles (the CSS variables) for one of Tributary's own themes. */
export function accentRoles(accent: string, theme: Theme): Record<string, string> {
  const color = parseHex(accent) ?? (parseHex(DEFAULT_ACCENT) as Rgb);
  const [end, pair] = partners(toHex(color), ACCENTS).map((hex) => parseHex(hex) as Rgb);
  // Text on the gradient: white, unless the colours are light enough that dark reads better.
  const middle = mix(color, end, 0.5);
  const onAccent = luminance(middle) > 0.5 ? "#0d0f13" : "#ffffff";
  // Text in the accent colour has to read on everything it's on, whatever colour was picked: a
  // selected row is the one it reads on least.
  const [background, toward] = theme === "dark" ? [DARK_SELECTED, WHITE] : [LIGHT_SELECTED, BLACK];
  const legible = (rgb: Rgb) => toHex(readable(rgb, background, toward, TEXT_CONTRAST));
  const text =
    theme === "dark"
      ? { text: mix(color, WHITE, 0.45), soft: mix(color, DARK_TEXT, 0.6), strong: mix(color, WHITE, 0.82) }
      : { text: mix(color, BLACK, 0.4), soft: mix(color, LIGHT_TEXT, 0.48), strong: mix(color, BLACK, 0.6) };
  return {
    "--accent": toHex(color),
    "--accent-rgb": color.map(Math.round).join(" "),
    "--accent-2": toHex(end),
    "--accent-pair": toHex(pair),
    "--accent-pair-rgb": pair.map(Math.round).join(" "),
    "--on-accent": onAccent,
    "--accent-ink": legible(color),
    "--accent-text": legible(text.text),
    // A button filled with the accent: its colours deepened until white reads on them, with
    // room to spare for the button brightening when it's pointed at.
    "--accent-fill": toHex(readable(color, WHITE, BLACK, FILL_CONTRAST)),
    "--accent-fill-2": toHex(readable(end, WHITE, BLACK, FILL_CONTRAST)),
    "--accent-soft-text": legible(text.soft),
    "--accent-strong-text": legible(text.strong),
  };
}
