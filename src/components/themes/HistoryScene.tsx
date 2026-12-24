// The Themes window's preview, first scene: a small Tributary with its sidebar, its graph and a
// file's changes. What's in it (branches, commits, code) is made up, and the same in every language.
import type { ReactNode } from "react";
import { t } from "../../i18n";
import { draw, paint } from "./paint";
import { SceneText } from "./SceneText";

type Check = "success" | "pending" | "failure";
interface Commit {
  message: string;
  lane: number;
  /** Its branch's or tag's label. */
  label?: { name: string; kind: "main" | "branch" | "tag" };
  check: Check;
  /** Its author's initials; a merge has none. */
  who?: string;
}

const COMMITS: Commit[] = [
  { message: "Remember the last notebook opened", lane: 0, label: { name: "main", kind: "main" }, check: "success", who: "MC" },
  { message: "Merge search-as-you-type", lane: 0, check: "success" },
  { message: "Highlight the words that match", lane: 1, label: { name: "search", kind: "branch" }, check: "pending", who: "PN" },
  { message: "Search titles while you type", lane: 1, check: "success", who: "PN" },
  { message: "Fix the crash on an empty note", lane: 0, label: { name: "v1.4", kind: "tag" }, check: "failure", who: "TP" },
  { message: "Export a notebook as Markdown", lane: 2, label: { name: "export", kind: "branch" }, check: "success", who: "RB" },
  { message: "Keep the headings when exporting", lane: 2, check: "success", who: "RB" },
  { message: "Sync notes in the background", lane: 3, label: { name: "sync", kind: "branch" }, check: "success", who: "SO" },
  { message: "Retry when the network drops", lane: 3, check: "pending", who: "SO" },
  { message: "Tidy up the toolbar", lane: 0, check: "success", who: "MC" },
  { message: "Prepare the 1.4 release notes", lane: 0, check: "success", who: "TP" },
  { message: "Open links in the browser", lane: 0, check: "success", who: "MC" },
  { message: "Faster start with many notebooks", lane: 0, check: "success", who: "PN" },
  { message: "Dark icons for light windows", lane: 0, check: "success", who: "RB" },
];
/** The commit that's selected. */
const SELECTED = 2;
/** Each branch: its lane, the row it's merged in (null when it isn't yet) and the one it starts from. */
const BRANCHES: { lane: number; into: number | null; from: number }[] = [
  { lane: 1, into: 1, from: 4 },
  { lane: 2, into: null, from: 9 },
  { lane: 3, into: null, from: 10 },
];

const ROW = 34;
/** With compact rows. */
const COMPACT_ROW = 25;
const GRAPH_WIDTH = 96;
const BEND = 11;
const laneRole = (lane: number) => (lane === 0 ? "--lane-main" : `--lane-${lane - 1}`);

function Graph({ rowHeight, dots }: { rowHeight: number; dots: boolean }) {
  const x = (lane: number) => 16 + lane * ((GRAPH_WIDTH - 32) / 3);
  const y = (row: number) => row * rowHeight + rowHeight / 2;
  const height = COMMITS.length * rowHeight;
  return (
    <svg className="theme-scene-graph" width={GRAPH_WIDTH} height={height} viewBox={`0 0 ${GRAPH_WIDTH} ${height}`} fill="none" strokeWidth={2}>
      <path d={`M${x(0)} 0V${height}`} {...draw({ line: laneRole(0) })} />
      {BRANCHES.map(({ lane, into, from }) => {
        const start = into === null ? `M${x(lane)} 0` : `M${x(0)} ${y(into)}H${x(lane) - BEND}Q${x(lane)} ${y(into)} ${x(lane)} ${y(into) + BEND}`;
        return <path key={lane} d={`${start}V${y(from) - BEND}Q${x(lane)} ${y(from)} ${x(lane) - BEND} ${y(from)}H${x(0)}`} {...draw({ line: laneRole(lane) })} />;
      })}
      {COMMITS.map((commit, row) => (
        <g key={commit.message}>
          {row === SELECTED && <circle cx={x(commit.lane)} cy={y(row)} r={dots ? 8.5 : 11.5} {...draw({ fill: "--graph-ring" })} />}
          <circle cx={x(commit.lane)} cy={y(row)} r={!commit.who ? 4.5 : dots ? 6 : 9} {...draw({ fill: laneRole(commit.lane) })} />
          {commit.who && !dots && (
            <text x={x(commit.lane)} y={y(row) + 3.2} textAnchor="middle" {...draw({ ink: "--on-lane" })}>
              {commit.who}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function Label({ name, kind, lane }: { name: string; kind: "main" | "branch" | "tag"; lane: number }) {
  if (kind === "main") return <span className="theme-scene-label" data-fill="--lane-main" style={{ background: "var(--lane-main)", borderColor: "var(--lane-main)", color: "var(--on-lane-main)" }}><SceneText>{name}</SceneText></span>;
  const role = kind === "tag" ? "--text-muted" : laneRole(lane);
  // A tint of its colour, as the labels in the list are.
  return (
    <span
      className="theme-scene-label"
      data-ink="--text"
      data-fill={role}
      style={{ background: `color-mix(in srgb, var(${role}) 22%, transparent)`, borderColor: `color-mix(in srgb, var(${role}) 55%, transparent)`, color: "var(--text)" }}
    >
      <SceneText>{name}</SceneText>
    </span>
  );
}

/** A piece of code: a word in one of the code's colours, or as it is. */
const CODE_ROLES = { k: "keyword", s: "string", n: "number", c: "comment", f: "function", t: "type", a: "attribute", g: "tag" } as const;
type Piece = string | [keyof typeof CODE_ROLES, string];
type Line = [change: "" | "+" | "−", number: number, ...pieces: Piece[]];
const LINES: Line[] = [
  ["", 41, ["k", "export function"], " ", ["f", "highlight"], "(text) {"],
  ["−", 42, "  ", ["k", "return"], " text;"],
  ["+", 42, "  ", ["c", "// Every word that matches."]],
  ["+", 43, "  ", ["k", "const"], " words = ", ["f", "split"], "(", ["s", '" "'], ");"],
  ["+", 44, "  ", ["k", "return"], " ", ["f", "mark"], "(words, ", ["n", "2"], ");"],
  ["", 45, "}"],
  ["", 46, ""],
  ["", 47, ["k", "type"], " ", ["t", "Match"], " = ", ["t", "string"], ";"],
  ["", 48, ""],
  ["", 49, ["c", "// How it looks in a note."]],
  ["", 50, "<", ["g", "mark"], " ", ["a", "class"], "=", ["s", '"hit"'], ">"],
  ["", 51, "  {word}"],
  ["", 52, "</", ["g", "mark"], ">"],
  ["", 53, ""],
  ["", 54, ["k", "const"], " LIMIT = ", ["n", "200"], ";"],
  ["−", 55, ["k", "const"], " SPEED = ", ["n", "400"], ";"],
  ["+", 55, ["k", "const"], " SPEED = ", ["n", "120"], ";"],
  ["", 56, ""],
  ["", 57, ["k", "export default"], " {"],
  ["", 58, "  ", ["a", "limit"], ": LIMIT,"],
  ["", 59, "  ", ["a", "speed"], ": SPEED,"],
  ["", 60, "};"],
];

function CodeLine({ line: [change, number, ...pieces] }: { line: Line }) {
  const side = change === "+" ? "added" : change === "−" ? "removed" : null;
  return (
    <div className="theme-scene-line" {...(side ? paint({ fill: `--${side}`, tint: 0.1 }) : {})}>
      <i {...paint({ ink: side ? `--${side}-number` : "--text-faint" })}>{number}</i>
      <b {...paint({ ink: side ? `--${side}-number` : "--text-faint" })}>{change}</b>
      <code {...paint({ ink: "--text" })}>
        {pieces.map((piece, index): ReactNode => {
          if (typeof piece === "string") return piece;
          return (
            <span key={index} {...paint({ ink: `--syntax-${CODE_ROLES[piece[0]]}` })}>
              {piece[1]}
            </span>
          );
        })}
      </code>
    </div>
  );
}

/** The sidebar. */
function Side() {
  const heading = (text: string) => <em {...paint({ ink: "--text-muted" })}>{text}</em>;
  return (
    <div className="theme-scene-side" {...paint({ fill: "--bg-panel", line: "--border" })}>
      {heading(t("common.branches"))}
      {["main", "search", "export", "sync"].map((name, lane) => (
        <span key={name} {...paint(lane === 0 ? { ink: "--text", fill: "--bg-selected" } : { ink: "--text-secondary" })}>
          <i {...paint({ fill: laneRole(lane) })} />
          <SceneText>{name}</SceneText>
        </span>
      ))}
      {heading(t("repoSettingsDialog.remotes"))}
      <span {...paint({ ink: "--text-secondary" })}><SceneText>{"origin"}</SceneText></span>
      {heading(t("common.stashes"))}
      <span {...paint({ ink: "--text-secondary" })}><SceneText>{"Try a sidebar"}</SceneText></span>
    </div>
  );
}

/** A file's changes. */
function Detail() {
  return (
    <div className="theme-scene-detail" {...paint({ fill: "--bg", line: "--border" })}>
      <div className="theme-scene-file" {...paint({ fill: "--bg-panel", line: "--border" })}>
        <b {...paint({ ink: "--added-ink" })}>+3</b>
        <b {...paint({ ink: "--deleted-ink" })}>−1</b>
        <span {...paint({ ink: "--text", fill: "--bg-selected" })}><SceneText>{"highlight.ts"}</SceneText></span>
      </div>
      <div className="theme-scene-code">
        {LINES.map((line) => (
          <CodeLine key={`${line[0]}${line[1]}`} line={line} />
        ))}
      </div>
      <div className="theme-scene-foot" {...paint({ fill: "--bg-panel", line: "--border" })}>
        <span className="theme-scene-tag" {...paint({ ink: "--success-text", fill: "--success", tint: 0.14 })}>
          <SceneText>{t("ciStates.checksPassed")}</SceneText>
        </span>
        <span {...paint({ ink: "--accent-text" })}>{t("themePreview.viewOnGithub")}</span>
      </div>
    </div>
  );
}

/** How the scene is drawn, for settings that aren't colours, and for places with little room. */
export interface HistoryLook {
  /** Compact rows, as the commit list can have. */
  compact?: boolean;
  /** Commits are dots on the graph, rather than their authors' initials. */
  dots?: boolean;
  /** Only the commits, without the sidebar and the file. */
  listOnly?: boolean;
}

export function HistoryScene({ compact = false, dots = false, listOnly = false }: HistoryLook) {
  const rowHeight = compact ? COMPACT_ROW : ROW;
  return (
    <div className="theme-scene-history">
      {!listOnly && <Side />}
      <div className="theme-scene-list" {...paint({ fill: "--bg" })}>
        <Graph rowHeight={rowHeight} dots={dots} />
        {COMMITS.map((commit, row) => (
          <div key={commit.message} className="theme-scene-row" {...paint(row === SELECTED ? { fill: "--bg-selected" } : {}, { height: rowHeight })}>
            {commit.label && <Label {...commit.label} lane={commit.lane} />}
            <span className="theme-scene-message" {...paint({ ink: "--text" })}>
              {commit.message}
            </span>
            <i {...paint({ fill: `--check-${commit.check}` })} />
          </div>
        ))}
      </div>
      {!listOnly && <Detail />}
    </div>
  );
}
