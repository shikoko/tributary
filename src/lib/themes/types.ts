// What a theme is: every colour it gives the app, and what a theme of yours is saved as.
import type { KindPreset } from "../appearance";

/**
 * The CSS variables that colour the app (theme.css says what each is for), with their values:
 * a hex code, a see-through colour, or channels ("20 22 27") for the ones ending in -rgb.
 */
export type Roles = Record<string, string>;

/** The themes that come with Tributary. */
export type BuiltInId = "tributary-light" | "tributary-dark" | "catppuccin-latte" | "catppuccin-frappe" | "catppuccin-macchiato" | "catppuccin-mocha";

/** An accent to choose: its colour, where its gradient ends, and a different colour that goes with it. */
export interface AccentChoice {
  name: string;
  color: string;
  end: string;
  pair: string;
}

/** Every colour of a theme, worked out. */
export interface Look {
  dark: boolean;
  roles: Roles;
  /** The graph's lane colours, but main's. */
  lanes: string[];
  /** The main branch's colour, and the ones for each kind of branch. */
  branches: Record<"main" | KindPreset | "other", string>;
  /** What the circles with people's initials are filled with. */
  avatars: string[];
}

/** The main colours of a theme of yours: the rest of its colours follow them. */
export type MainColour = "background" | "text" | "accent" | "added" | "removed" | "warnings";

/** A theme of yours: one that comes with Tributary, and what you changed in it. */
export interface OwnTheme {
  id: string;
  name: string;
  /** The theme it's made from. */
  start: BuiltInId;
  /** The main colours you changed (`#rrggbb`). */
  main: Partial<Record<MainColour, string>>;
  /** Single colours you changed, by role (`#rrggbb`). They win over what follows the main ones. */
  set: Record<string, string>;
  /** Those of them that don't show for now: what's chosen in Settings for every theme (another palette for the graph, say) does. */
  aside: string[];
}
