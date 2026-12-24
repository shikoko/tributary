// Putting the colours in use on the page: as CSS variables over theme.css's, and as the colours
// canvases are given, as they can't use CSS variables.
import type { Appearance, Theme } from "./appearance";
import { lookFor } from "./themes/look";

/** Switch the page to these colours. */
export function applyAppearance(appearance: Appearance, theme: Theme, root: HTMLElement = document.documentElement) {
  root.dataset.theme = theme;
  root.dataset.diffColors = appearance.diffColors;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", theme);
  for (const [name, value] of Object.entries(lookFor(appearance, theme).roles)) root.style.setProperty(name, value);
}

/** The colours canvases draw with. */
export interface CanvasColors {
  background: string;
  selectedBackground: string;
  accent: string;
  ring: string;
  match: string;
  faint: string;
  border: string;
  borderStrong: string;
  lanes: string[];
}

export function canvasColors(appearance: Appearance, theme: Theme): CanvasColors {
  const { roles, lanes } = lookFor(appearance, theme);
  return {
    background: roles["--bg"],
    selectedBackground: roles["--bg-selected"],
    accent: roles["--accent"],
    ring: roles["--graph-ring"],
    match: roles["--match"],
    faint: roles["--text-faint"],
    border: roles["--border"],
    borderStrong: roles["--border-strong"],
    lanes,
  };
}
