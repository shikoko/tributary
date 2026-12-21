// Tributary's logo: its branches flowing into one, alone or on its tile.
import { useId } from "react";

/** The logo's main line, without its tile: from above the merge to below the older commit. */
export const LOGO_MAIN = "M380 190V890";
/** On its tile, the main line runs from edge to edge. */
const LOGO_MAIN_TILE = "M380 1060V-40";
/** The logo's branch: up from `from`, then one smooth bend into the merge. */
export const logoBranch = (from = 890) => `M700 ${from}V700C700 520 380 520 380 330`;
/** The width of the logo's lines. */
export const LOGO_WIDTH = 96;
/** The commits, as [x, y, radius, hole]: the merge, and an older one on the main line. */
export const LOGO_COMMITS: [number, number, number, number][] = [
  [380, 330, 104, 40],
  [380, 760, 76, 30],
];
/** The mark alone, in the middle of a square. */
export const LOGO_VIEWBOX = "102 130 820 820";

/** The app icon's tile: a rounded square with continuous (Apple-style) corners. */
const LOGO_TILE = "M924 512C924 922 922 924 512 924C102 924 100 922 100 512C100 102 102 100 512 100C922 100 924 102 924 512Z";

/**
 * What the logo's drawing refers to, by `id`: `${id}-branch`, the branch's colours (the
 * graph's pink where it starts, violet where it joins), and `${id}-holes`, a mask that cuts
 * the commits' holes right through, so they show whatever is behind them.
 */
export function LogoDefs({ id, from = 890 }: { id: string; from?: number }) {
  return (
    <defs>
      <linearGradient id={`${id}-branch`} gradientUnits="userSpaceOnUse" x1="0" y1={from} x2="0" y2="330">
        <stop offset="0" stopColor="#ff4f9a" />
        <stop offset="1" stopColor="#8f6bff" />
      </linearGradient>
      <mask id={`${id}-holes`} maskUnits="userSpaceOnUse" x="-100" y="-100" width="1224" height="1224">
        <rect x="-100" y="-100" width="1224" height="1224" fill="#fff" />
        {LOGO_COMMITS.map(([x, y, , hole]) => (
          <circle key={y} cx={x} cy={y} r={hole} fill="#000" />
        ))}
      </mask>
    </defs>
  );
}

/** The logo's commits, in the theme's ink. */
export const LogoCommits = ({ merge }: { merge?: string }) =>
  LOGO_COMMITS.map(([x, y, r], i) => (
    <circle key={y} className={i === 0 ? merge : undefined} cx={x} cy={y} r={r} style={{ fill: "var(--logo-ink)" }} />
  ));

/**
 * Tributary's logo, drawn like the app icon (tools/icons/draw.py): a branch in the graph's
 * colours bends in to join the main line at a commit, as a merged branch does in the history.
 * The main line and the commits are in the theme's colours (dark on light, white on dark).
 * With `tile`, it's the whole app icon; without, just the mark.
 */
export function Logo({ size = 32, tile = false }: { size?: number; tile?: boolean }) {
  const id = useId().replace(/:/g, "");
  const mark = (
    <g mask={`url(#${id}-holes)`}>
      <g fill="none" strokeWidth={LOGO_WIDTH} strokeLinecap="round">
        <path d={logoBranch(tile ? 1060 : 890)} stroke={`url(#${id}-branch)`} />
        <path d={tile ? LOGO_MAIN_TILE : LOGO_MAIN} style={{ stroke: "var(--logo-ink)" }} />
      </g>
      <LogoCommits />
    </g>
  );
  if (!tile) {
    return (
      <svg width={size} height={size} viewBox={LOGO_VIEWBOX} aria-hidden="true">
        <LogoDefs id={id} />
        {mark}
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="100 100 824 824" aria-hidden="true" className="logo-tile">
      <LogoDefs id={id} from={924} />
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" style={{ stopColor: "var(--logo-tile-top)" }} />
          <stop offset="1" style={{ stopColor: "var(--logo-tile-bottom)" }} />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <path d={LOGO_TILE} />
        </clipPath>
      </defs>
      <path d={LOGO_TILE} fill={`url(#${id}-bg)`} />
      <g clipPath={`url(#${id}-clip)`}>{mark}</g>
      <path d={LOGO_TILE} fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth="5" />
    </svg>
  );
}
