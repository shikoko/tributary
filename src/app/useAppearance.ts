import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { APPEARANCE_KEY, DEFAULT_APPEARANCE, effectiveTheme, normalizeAppearance, type Appearance, type CiDots, type CurveStyle, type GraphNodes, type Theme } from "../lib/appearance";
import { applyAppearance, canvasColors, type CanvasColors } from "../lib/applyAppearance";
import { chooseTheme } from "../lib/themes/change";
import { lookFor } from "../lib/themes/look";
import { setAppIcon } from "../api";
import { branchScheme, type BranchScheme } from "../lib/branchColours";
import { readSetting } from "../lib/settings";

const darkQuery = () => (typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null);

/** Whether the system is in its dark mode (as far as the window can tell). */
export const systemIsDark = () => darkQuery()?.matches ?? true;

/** The theme in use and the colours canvases draw with. */
export interface ThemeInfo {
  theme: Theme;
  colors: CanvasColors;
  curves: CurveStyle;
  nodes: GraphNodes;
  ciDots: CiDots;
  /** How the graph colours its branches. */
  branches: BranchScheme;
  /** What the circles with people's initials are filled with. */
  avatars: string[];
  /** Whether the theme in use is dark or light: `theme`, unless another is being tried on. */
  using: Theme;
  /** Try a theme on: the page shows it, without it being chosen, until this is given null. */
  tryOn: (id: string | null) => void;
}

const themeInfo = (appearance: Appearance, theme: Theme): Omit<ThemeInfo, "using" | "tryOn"> => ({
  theme,
  colors: canvasColors(appearance, theme),
  curves: appearance.curves,
  nodes: appearance.nodes,
  ciDots: appearance.ciDots,
  branches: branchScheme(appearance, theme),
  avatars: lookFor(appearance, theme).avatars,
});

export const ThemeContext = createContext<ThemeInfo>({ ...themeInfo(DEFAULT_APPEARANCE, "dark"), using: "dark", tryOn: () => {} });

/** The colours canvases (the graph, waveforms, 3D views) draw with. */
export function useThemeColors(): CanvasColors {
  return useContext(ThemeContext).colors;
}

/** Before the first render: the remembered colours, so the window doesn't start in the wrong ones. */
export function applyStoredAppearance() {
  const appearance = normalizeAppearance(readSetting<Partial<Appearance> | null>(APPEARANCE_KEY, null));
  applyAppearance(appearance, effectiveTheme(appearance.theme, systemIsDark()));
  // index.html starts dark, so the window isn't white while the app loads; the theme takes over now.
  document.body.style.removeProperty("background");
}

/** The window's own parts (title bar, window background) in the same theme. */
function applyToWindow(choice: Appearance["theme"], background: string) {
  try {
    const window = getCurrentWindow();
    window.setTheme(choice === "system" ? null : choice).catch(() => {});
    window.setBackgroundColor(background).catch(() => {});
  } catch {
    // Not in the app (the browser preview).
  }
}

/**
 * Apply `value` (stored settings, possibly old or partial) and follow the system's theme when
 * asked. While a theme is tried on, the page shows it, and the window's own parts (its title
 * bar and icon) stay with the theme in use.
 */
export function useAppearance(value: Partial<Appearance> | undefined): ThemeInfo {
  const [tried, tryOn] = useState<string | null>(null);
  const kept = useMemo(() => normalizeAppearance(value ?? DEFAULT_APPEARANCE), [value]);
  const [systemDark, setSystemDark] = useState(systemIsDark);
  useEffect(() => {
    const query = darkQuery();
    if (!query) return;
    const onChange = () => setSystemDark(query.matches);
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const shown = useMemo(() => {
    if (!tried) return { appearance: kept, theme: effectiveTheme(kept.theme, systemDark) };
    // Tried on, a light theme shows even when the system is dark.
    const appearance = chooseTheme({ ...kept, theme: "dark" }, tried);
    return { appearance, theme: effectiveTheme(appearance.theme, systemDark) };
  }, [kept, tried, systemDark]);
  useLayoutEffect(() => applyAppearance(shown.appearance, shown.theme), [shown]);

  const theme = effectiveTheme(kept.theme, systemDark);
  const info = useMemo(() => ({ ...themeInfo(shown.appearance, shown.theme), using: theme, tryOn }), [shown, theme]);
  const background = canvasColors(kept, theme).background;
  useEffect(() => applyToWindow(kept.theme, background), [kept.theme, background]);
  // The app's icon follows the theme too (the light one when it's light, the dark one when dark).
  useEffect(() => {
    setAppIcon(theme === "dark").catch(() => {});
  }, [theme]);
  return info;
}
