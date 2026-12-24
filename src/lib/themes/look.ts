// The colours in use: the theme's, with what you chose over it in Settings (the graph's
// colours, the checks', blue and orange lines), and on top the single colours you changed in a
// theme of your own.
import { CHECK_STATES, type Appearance, type Theme } from "../appearance";
import { textOn } from "../colourMath";
import { LANE_PALETTES } from "../palettes";
import { builtIn, builtInLook, DEFAULT_THEMES, isBuiltIn } from "./builtIn";
import { setRole } from "./channels";
import { follow, isDark } from "./follow";
import { ownIsDark } from "./own";
import { laneOf } from "./roles";
import type { BuiltInId, Look, OwnTheme } from "./types";

export const ownTheme = (appearance: Appearance, id: string): OwnTheme | undefined => appearance.ownThemes.find((theme) => theme.id === id);

/** The id of the theme used when the window is dark, or light. */
export const themeFor = (appearance: Appearance, theme: Theme): string => (theme === "dark" ? appearance.darkTheme : appearance.lightTheme);

/** The built-in theme used when the window is dark, or light, or the one it's made from when it's one of yours. */
export function startOf(appearance: Appearance, theme: Theme): BuiltInId {
  const id = themeFor(appearance, theme);
  return ownTheme(appearance, id)?.start ?? (isBuiltIn(id) ? id : DEFAULT_THEMES[theme]);
}

/** Whether the theme with this id is a dark or a light one. */
export function kindOf(appearance: Appearance, id: string): Theme {
  const own = ownTheme(appearance, id);
  return (own ? ownIsDark(own) : builtIn(id as BuiltInId).dark) ? "dark" : "light";
}

/** The accent chosen for a built-in theme, if it isn't its own. Tributary's two share one. */
export function chosenAccent(appearance: Appearance, id: BuiltInId): string | undefined {
  return id === "tributary-dark" || id === "tributary-light" ? appearance.accent : appearance.accents[id];
}

const looks = new WeakMap<Appearance, Map<string, Look>>();

/** Every colour of the theme with this id, as it shows with the rest of `appearance`. */
export function lookOf(appearance: Appearance, id: string): Look {
  const known = looks.get(appearance) ?? new Map<string, Look>();
  looks.set(appearance, known);
  let look = known.get(id);
  if (!look) known.set(id, (look = worked(appearance, id)));
  return look;
}

function worked(appearance: Appearance, id: string): Look {
  const own = ownTheme(appearance, id);
  const { diffColors } = appearance;
  const base = own
    ? follow(builtInLook(own.start, own.main.accent, diffColors), own.main, diffColors === "blue-orange")
    : builtInLook(isBuiltIn(id) ? id : "tributary-dark", isBuiltIn(id) ? chosenAccent(appearance, id) : undefined, diffColors);
  const roles = { ...base.roles };
  let { dark, lanes, branches } = base;
  // What's chosen in Settings goes over any theme.
  if (appearance.lanes !== "vivid") lanes = appearance.lanes === "custom" ? appearance.customLanes : LANE_PALETTES[appearance.lanes][dark ? "dark" : "light"];
  if (appearance.mainColour) branches = { ...branches, main: appearance.mainColour };
  for (const state of CHECK_STATES) {
    const chosen = appearance.checkColors[state];
    if (!chosen) continue;
    setRole(roles, `--check-${state}`, chosen);
    roles[`--on-check-${state}`] = textOn(chosen);
  }
  // The single colours changed in a theme of your own win over everything, but for those set aside.
  if (own) {
    lanes = [...lanes];
    for (const [role, colour] of Object.entries(own.set)) {
      if (own.aside.includes(role)) continue;
      const lane = laneOf(role);
      if (role === "--lane-main") branches = { ...branches, main: colour };
      else if (lane !== null) {
        if (lane < lanes.length) lanes[lane] = colour;
      } else setRole(roles, role, colour);
    }
    dark = isDark(roles["--bg"]);
  }
  return { ...base, dark, lanes, branches, roles: { ...roles, ...laneRoles(lanes, branches.main) } };
}

/** The graph's colours as CSS variables, for the pictures of a theme (the graph itself is given them). */
function laneRoles(lanes: string[], main: string) {
  const roles: Record<string, string> = { "--lane-main": main, "--on-lane-main": textOn(main) };
  // As many as there can be, so one theme's never stay on under another's.
  for (let index = 0; index < 16; index++) roles[`--lane-${index}`] = lanes[index % lanes.length];
  return roles;
}

/** The colours of the theme in use when the window is dark, or light. */
export const lookFor = (appearance: Appearance, theme: Theme): Look => lookOf(appearance, themeFor(appearance, theme));

/** The lane colours in use: the theme's, another palette, or your own. */
export const lanePalette = (appearance: Appearance, theme: Theme): string[] => lookFor(appearance, theme).lanes;

/** A look as the style of an element: everything in it is in the theme's colours, whichever the window's in. */
export function lookStyle(look: Look): Record<string, string> {
  return {
    ...look.roles,
    // Worked out on the page from the window's own theme, so said again here.
    "--focus-ring": "2px solid var(--accent)",
    color: "var(--text)",
    colorScheme: look.dark ? "dark" : "light",
  };
}

