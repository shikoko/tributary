// A theme as a small picture: a window with its sidebar, a little of its graph and its colours.
import type { Look } from "../../lib/themes/types";

/** The picture beside a theme's name in the Themes window: its background, accent and three of the graph's colours. */
export function ThemeChip({ look: { roles, lanes, branches } }: { look: Look }) {
  return (
    <svg className="theme-swatches" width={40} height={28} viewBox="0 0 40 28" aria-hidden>
      <rect width={40} height={28} fill={roles["--bg"]} />
      <rect width={9} height={28} fill={roles["--bg-panel"]} />
      <path d="M9.5 0V28" stroke={roles["--border"]} />
      <rect x={14} y={7} width={18} height={3} rx={1.5} fill={roles["--accent"]} />
      {[branches.main, lanes[0], lanes[1]].map((colour, index) => (
        <circle key={index} cx={17 + index * 8} cy={20} r={3} fill={colour} />
      ))}
    </svg>
  );
}

/** The larger one, on a theme's tile. */
export function ThemePicture({ look: { roles, lanes, branches } }: { look: Look }) {
  const row = (y: number, ...bars: [x: number, width: number, colour: string][]) => bars.map(([x, width, colour]) => <rect key={`${x} ${y}`} x={x} y={y - 1.25} width={width} height={2.5} rx={1.25} fill={colour} />);
  return (
    <svg className="theme-picture" viewBox="0 0 110 50" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect x={-40} width={190} height={50} fill={roles["--bg"]} />
      <rect x={-40} width={57} height={50} fill={roles["--bg-panel"]} />
      <path d="M17.5 0V50" stroke={roles["--border"]} />
      <g fill="none" strokeWidth={2}>
        <path d="M43 13H47Q51 13 51 17V33Q51 37 47 37H43" stroke={lanes[0]} />
        <path d="M43 6V44" stroke={branches.main} />
      </g>
      <circle cx={43} cy={13} r={2.75} fill={branches.main} />
      <circle cx={43} cy={37} r={2.75} fill={branches.main} />
      <circle cx={51} cy={25} r={2.75} fill={lanes[0]} />
      {row(13, [59, 22, roles["--text"]])}
      {row(25, [59, 27, roles["--accent"]])}
      {row(37, [59, 12, roles["--success"]], [74, 9, roles["--danger"]])}
    </svg>
  );
}
