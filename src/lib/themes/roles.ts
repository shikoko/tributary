// Every colour people can change in a theme, in groups, by the name the Themes window calls it.
// The names are phrases of their own: `themeColours.` and the role, like themeColours.bg-panel.
import type { MainColour } from "./types";

export type GroupId = "window" | "text" | "accent" | "graph" | "lines" | "code" | "checks" | "messages" | "team";

/** As many of the graph's colours as a theme comes with. */
export const LANES = 12;

const LANE = /^--lane-(\d+)$/;
/** Which of the graph's colours `role` is, from 0, or null when it isn't one. */
export function laneOf(role: string): number | null {
  const found = LANE.exec(role);
  return found ? Number(found[1]) : null;
}

export const GROUPS: { id: GroupId; roles: string[] }[] = [
  {
    id: "window",
    roles: [
      "--bg", "--bg-panel", "--bg-raised", "--bg-hover", "--bg-selected", "--bg-active", "--chrome", "--chrome-raised", "--chrome-hover",
      "--border", "--border-strong", "--border-hover", "--scrollbar", "--scrollbar-hover", "--sunken", "--shadow", "--scrim", "--checker-a", "--checker-b",
    ],
  },
  { id: "text", roles: ["--text", "--text-secondary", "--text-muted", "--text-faint"] },
  {
    id: "accent",
    roles: [
      "--accent", "--accent-2", "--accent-fill", "--accent-fill-2", "--on-accent-fill", "--on-accent", "--accent-ink", "--accent-text", "--accent-strong-text",
      "--accent-pair", "--knob",
    ],
  },
  {
    id: "graph",
    roles: ["--lane-main", ...Array.from({ length: LANES }, (_, index) => `--lane-${index}`), "--graph-ring", "--on-lane", "--on-bright", "--match"],
  },
  { id: "lines", roles: ["--added", "--removed", "--added-number", "--removed-number", "--added-ink", "--modified-ink", "--deleted-ink"] },
  {
    id: "code",
    roles: ["--syntax-keyword", "--syntax-string", "--syntax-number", "--syntax-comment", "--syntax-function", "--syntax-type", "--syntax-attribute", "--syntax-tag"],
  },
  { id: "checks", roles: ["--check-pending", "--check-success", "--check-failure", "--on-check-pending", "--on-check-success", "--on-check-failure"] },
  {
    id: "messages",
    roles: [
      "--info", "--info-text", "--info-strong-text", "--notice", "--notice-text", "--warning", "--warning-text", "--warning-soft-text", "--warning-strong-text",
      "--danger", "--danger-text", "--danger-bright-text", "--danger-strong-text", "--danger-solid", "--danger-solid-hover", "--on-danger-solid",
      "--success", "--success-text", "--success-strong-text", "--safe-text", "--purple", "--pink",
    ],
  },
  { id: "team", roles: ["--kind-code", "--kind-art", "--kind-levels", "--kind-audio", "--kind-other", "--team-other"] },
];

/** Every role people can change. */
export const ROLES: string[] = GROUPS.flatMap((group) => group.roles);
export const groupOf = (role: string): GroupId => GROUPS.find((group) => group.roles.includes(role))?.id ?? "window";

/** The few the rest follow, each with the role that has its colour. */
export const MAIN_COLOURS: { id: MainColour; role: string }[] = [
  { id: "background", role: "--bg" },
  { id: "text", role: "--text" },
  { id: "accent", role: "--accent" },
  { id: "added", role: "--success" },
  { id: "removed", role: "--danger" },
  { id: "warnings", role: "--warning" },
];

/** What most text can be on: the window and its panels, menus and cards, rows pointed at or selected, and tabs. */
export const SURFACES = ["--bg", "--bg-panel", "--bg-raised", "--bg-hover", "--bg-selected", "--chrome", "--chrome-raised"];

/** Text, and the colours it's read on. */
export const READ_ON: Record<string, string[]> = {
  ...Object.fromEntries(
    [
      "--text", "--text-secondary", "--text-muted", "--text-faint", "--accent-ink", "--accent-text", "--accent-soft-text", "--accent-strong-text",
      "--info-text", "--info-strong-text", "--danger-text", "--danger-strong-text", "--danger-bright-text", "--warning-text", "--warning-soft-text", "--warning-strong-text",
      "--notice-text", "--success-text", "--success-strong-text", "--safe-text", "--added-ink", "--modified-ink", "--deleted-ink", "--added-number", "--removed-number",
      "--syntax-keyword", "--syntax-string", "--syntax-number", "--syntax-comment", "--syntax-function", "--syntax-type", "--syntax-attribute", "--syntax-tag", "--purple", "--pink",
    ].map((role) => [role, SURFACES]),
  ),
  "--on-accent-fill": ["--accent-fill", "--accent-fill-2"],
  "--on-danger-solid": ["--danger-solid", "--danger-solid-hover"],
  "--on-check-pending": ["--check-pending"],
  "--on-check-success": ["--check-success"],
  "--on-check-failure": ["--check-failure"],
};
