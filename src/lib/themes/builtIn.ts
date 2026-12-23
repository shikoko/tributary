// The themes that come with Tributary: its own two and Catppuccin's four.
import { t } from "../../i18n";
import type { DiffColors, Theme } from "../appearance";
import { ACCENTS, accentRoles, BRANCH_COLOURS, DEFAULT_ACCENT, LANE_PALETTES } from "../palettes";
import { catppuccin, catppuccinAccents, type Flavour } from "./catppuccin";
import { TRIBUTARY, TRIBUTARY_BLUE_ORANGE } from "./tributary";
import type { AccentChoice, BuiltInId, Look } from "./types";

export interface BuiltIn {
  id: BuiltInId;
  name: string;
  /** Who made it, said under its name. */
  by?: string;
  dark: boolean;
}

/** In the order they're listed: light ones, then dark ones. */
export const BUILT_IN: BuiltIn[] = [
  { id: "tributary-light", name: t("themes.tributaryLight"), dark: false },
  { id: "catppuccin-latte", name: "Latte", by: "Catppuccin", dark: false },
  { id: "tributary-dark", name: t("themes.tributaryDark"), dark: true },
  { id: "catppuccin-frappe", name: "Frappé", by: "Catppuccin", dark: true },
  { id: "catppuccin-macchiato", name: "Macchiato", by: "Catppuccin", dark: true },
  { id: "catppuccin-mocha", name: "Mocha", by: "Catppuccin", dark: true },
];

export const isBuiltIn = (id: string): id is BuiltInId => BUILT_IN.some((theme) => theme.id === id);
export const builtIn = (id: BuiltInId) => BUILT_IN.find((theme) => theme.id === id) as BuiltIn;
/** The theme each kind starts with. */
export const DEFAULT_THEMES: Record<Theme, BuiltInId> = { dark: "tributary-dark", light: "tributary-light" };

const flavourOf = (id: BuiltInId) => (id.startsWith("catppuccin-") ? (id.slice("catppuccin-".length) as Flavour) : null);

/** The accents that go with a theme. */
export function accentsOf(id: BuiltInId): AccentChoice[] {
  const flavour = flavourOf(id);
  return flavour ? catppuccinAccents(flavour) : ACCENTS;
}

/** The accent a theme comes with. */
export const accentOf = (id: BuiltInId) => (flavourOf(id) ? accentsOf(id)[0].color : DEFAULT_ACCENT);

function tributary(theme: Theme, accent: string, diffColors: DiffColors): Look {
  return {
    dark: theme === "dark",
    roles: { ...TRIBUTARY[theme], ...(diffColors === "blue-orange" ? TRIBUTARY_BLUE_ORANGE[theme] : {}), ...accentRoles(accent, theme) },
    lanes: LANE_PALETTES.vivid[theme],
    branches: BRANCH_COLOURS[theme],
    // The vivid colours in both themes: the initials on them are dark.
    avatars: LANE_PALETTES.vivid.dark,
  };
}

/** Worked out once for each accent: Catppuccin's text is moved step by step until it reads. */
const known = new Map<string, Look>();

/** A built-in theme's colours, with `accent` in place of its own when given. */
export function builtInLook(id: BuiltInId, accent: string | undefined, diffColors: DiffColors): Look {
  const key = `${id} ${accent ?? ""} ${diffColors}`;
  let look = known.get(key);
  if (!look) {
    const flavour = flavourOf(id);
    look = flavour ? catppuccin(flavour, accent, diffColors === "blue-orange") : tributary(builtIn(id).dark ? "dark" : "light", accent ?? DEFAULT_ACCENT, diffColors);
    // Dragging through a colour's picker asks for many: only the latest are worth keeping.
    if (known.size > 60) known.clear();
    known.set(key, look);
  }
  return look;
}
