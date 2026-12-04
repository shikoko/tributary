import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { moved } from "../lib/order";
import { mainColour } from "../lib/branchColours";
import {
  ACCENTS,
  CHECK_DEFAULTS,
  CHECK_STATES,
  CI_DOTS,
  CURVE_STYLES,
  DEFAULT_APPEARANCE,
  LANE_PALETTE_LABELS,
  LANE_PALETTES,
  lanePalette,
  MAX_CUSTOM_LANES,
  normalizeAppearance,
  parseHex,
  toHex,
  type Appearance,
  type CheckState,
  type CiDots,
  type CurveStyle,
  type LaneChoice,
  type LanePaletteName,
  type Theme,
  type ThemeChoice,
} from "../lib/appearance";
import { BlockHeading, BranchWays, ColourSwatch, KindsTable } from "./BranchColourRows";
import { canvasScale } from "../lib/platform";
import { turn } from "./graphPainter";
import { CheckIcon, PlusIcon } from "./Icons";
import { NameList, type SettingRow } from "./SettingsDialog";
import { Button } from "./ui/Button";

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "Same as the system" },
];

/** Arrow keys move between a radio group's buttons, as in any radio group. */
function arrowKeys(event: KeyboardEvent<HTMLElement>) {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = buttons[(index + step + buttons.length) % buttons.length];
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.click();
}

/** Dark, light or the system's, each with a small picture of the window in it. */
function ThemePicker({ value, onChange }: { value: ThemeChoice; onChange: (value: ThemeChoice) => void }) {
  return (
    <div className="theme-picker" role="radiogroup" aria-label="Theme" onKeyDown={arrowKeys}>
      {THEMES.map((theme) => (
        <button
          key={theme.value}
          role="radio"
          aria-checked={value === theme.value}
          tabIndex={value === theme.value ? 0 : -1}
          className={`theme-choice${value === theme.value ? " chosen" : ""}`}
          onClick={() => onChange(theme.value)}
        >
          <span className={`theme-sample ${theme.value}`} aria-hidden>
            <span className="theme-sample-sidebar" />
            <span className="theme-sample-rows">
              <span />
              <span />
              <span />
            </span>
          </span>
          <span className="theme-choice-label">{theme.value === "system" ? "System" : theme.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A colour typed as `#rrggbb` (or `rrggbb`, or `#rgb`): applied once it's a whole colour. */
function HexField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (text: string) => {
    const rgb = parseHex(text);
    if (rgb) onChange(toHex(rgb));
    else setDraft(value);
  };
  return (
    <input
      className="hex-field mono"
      value={draft}
      spellCheck={false}
      maxLength={7}
      aria-label={label}
      onChange={(event) => {
        setDraft(event.target.value);
        // Applied as soon as it's six digits, without waiting for Enter.
        if (/^#?[0-9a-f]{6}$/i.test(event.target.value.trim())) commit(event.target.value);
      }}
      onBlur={() => commit(draft)}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit(draft);
        if (event.key === "Escape" && draft !== value) {
          event.stopPropagation();
          setDraft(value);
        }
      }}
    />
  );
}

/** The accent colours, and any colour you like (from the picker, or typed). */
function AccentPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const custom = !ACCENTS.some((accent) => accent.color === value);
  return (
    <div className="accent-row">
      <div className="accent-picker" role="radiogroup" aria-label="Accent colour" onKeyDown={arrowKeys}>
        {ACCENTS.map((accent) => {
          const chosen = accent.color === value;
          return (
            <button
              key={accent.color}
              role="radio"
              aria-checked={chosen}
              aria-label={accent.name}
              title={accent.name}
              tabIndex={chosen || (custom && accent === ACCENTS[0]) ? 0 : -1}
              className={`accent-swatch${chosen ? " chosen" : ""}`}
              style={{ background: `linear-gradient(135deg, ${accent.color}, ${accent.end})` }}
              onClick={() => onChange(accent.color)}
            >
              {chosen && <CheckIcon size={12} />}
            </button>
          );
        })}
        <label className={`accent-swatch accent-custom${custom ? " chosen" : ""}`} title="Pick any colour" style={custom ? { background: value } : undefined}>
          <input type="color" value={value} aria-label="Pick any accent colour" onChange={(event) => onChange(event.target.value)} />
          {custom ? <CheckIcon size={12} /> : <PlusIcon size={12} />}
        </label>
      </div>
      <HexField value={value} onChange={onChange} label="Accent colour, as a hex code" />
    </div>
  );
}

const CHECK_NAMES: Record<CheckState, string> = { pending: "Running", success: "Passed", failure: "Failed" };

/**
 * The checks' colours, running, passed and failed: the theme's, or yours. Click one to pick
 * another; "The theme's" goes back to the theme's three.
 */
function CheckColorsPicker({
  value,
  theme,
  onChange,
}: {
  value: Partial<Record<CheckState, string>>;
  theme: Theme;
  onChange: (value: Partial<Record<CheckState, string>>) => void;
}) {
  const own = CHECK_STATES.some((state) => value[state]);
  return (
    <div className="check-colors">
      {CHECK_STATES.map((state) => {
        const color = value[state] ?? CHECK_DEFAULTS[theme][state];
        return (
          <label key={state} className="check-color" title={`${CHECK_NAMES[state]}: ${color}${value[state] ? "" : ", the theme's"}. Click to pick another.`}>
            <span className="check-color-swatch" style={{ background: color }}>
              <input
                type="color"
                value={color}
                aria-label={`${CHECK_NAMES[state]} checks' colour`}
                onChange={(event) => onChange({ ...value, [state]: event.target.value })}
              />
            </span>
            <span className="check-color-name">{CHECK_NAMES[state]}</span>
          </label>
        );
      })}
      <Button kind="outline" size="small" disabled={!own} onClick={() => onChange({})}>
        The theme's
      </Button>
    </div>
  );
}

/** A row of the lane colours, for each choice, and yours. */
function LanePicker({ value, custom, theme, onChange }: { value: LaneChoice; custom: string[]; theme: Theme; onChange: (value: LaneChoice) => void }) {
  const choices: LaneChoice[] = [...(Object.keys(LANE_PALETTES) as LanePaletteName[]), "custom"];
  return (
    <div className="lane-picker" role="radiogroup" aria-label="Graph colours" onKeyDown={arrowKeys}>
      {choices.map((name) => {
        const colors = name === "custom" ? custom : LANE_PALETTES[name][theme];
        return (
          <button
            key={name}
            role="radio"
            aria-checked={value === name}
            tabIndex={value === name ? 0 : -1}
            className={`lane-choice${value === name ? " chosen" : ""}`}
            onClick={() => onChange(name)}
          >
            <span className="lane-sample" aria-hidden>
              {colors.length > 0 ? colors.slice(0, 8).map((color, index) => <span key={`${color}-${index}`} style={{ background: color }} />) : <span className="lane-sample-empty">
                  <PlusIcon size={12} />
                </span>}
            </span>
            <span>{name === "custom" ? "Your own" : LANE_PALETTE_LABELS[name]}</span>
          </button>
        );
      })}
    </div>
  );
}

const CI_DOT_LABELS: Record<CiDots, string> = { beside: "Beside", ringed: "Ringed", halo: "Halo", filled: "Filled" };

const BEND_LABELS: Record<CurveStyle, string> = { mixed: "Mixed", round: "Round", smooth: "Smooth", tight: "Tight", sweep: "Sweep" };

/** A sample's size, in CSS pixels, as .bend-sample has it. */
const BEND_SAMPLE = { width: 58, height: 36 };

/**
 * A commit on a lane, and two branches leaving it: one to the lane next door and one to the
 * lane after, turning as `style` turns them, drawn as the graph draws them.
 */
function BendSample({ style, lanes }: { style: CurveStyle; lanes: string[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const colours = lanes.slice(0, 3).join(" ");
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const [first, second, third] = colours.split(" ");
    const scale = canvasScale();
    element.width = BEND_SAMPLE.width * scale;
    element.height = BEND_SAMPLE.height * scale;
    context.scale(scale, scale);
    context.lineWidth = 2;
    // Three lanes, centred; the commit near the top of the first.
    const lane = (index: number) => BEND_SAMPLE.width / 2 - 14 + index * 14;
    const top = 11;
    context.strokeStyle = first;
    context.beginPath();
    context.moveTo(lane(0), 0);
    context.lineTo(lane(0), BEND_SAMPLE.height);
    context.stroke();
    // As the graph's own corners: a row's half height, at most a lane's width.
    const corner = Math.min(BEND_SAMPLE.height - top, 14) - 1;
    for (const [to, colour] of [[2, third ?? first], [1, second ?? first]] as const) {
      const path = new Path2D();
      turn(path, [lane(0), top], [lane(to), top], [lane(to), BEND_SAMPLE.height + 2], corner, style === "mixed" ? (to === 1 ? "smooth" : "round") : style);
      context.strokeStyle = colour;
      context.stroke(path);
    }
    context.fillStyle = first;
    context.beginPath();
    context.arc(lane(0), top, 4, 0, Math.PI * 2);
    context.fill();
  }, [style, colours]);
  return <canvas ref={canvas} className="bend-sample" aria-hidden />;
}

/** How the graph's lines turn, each drawn as the graph draws it. */
function BendPicker({ value, lanes, onChange }: { value: CurveStyle; lanes: string[]; onChange: (value: CurveStyle) => void }) {
  return (
    <div className="lane-picker" role="radiogroup" aria-label="Graph line bends" onKeyDown={arrowKeys}>
      {CURVE_STYLES.map((style) => (
        <button
          key={style}
          role="radio"
          aria-checked={value === style}
          tabIndex={value === style ? 0 : -1}
          className={`lane-choice${value === style ? " chosen" : ""}`}
          onClick={() => onChange(style)}
        >
          <BendSample style={style} lanes={lanes} />
          <span>{BEND_LABELS[style]}</span>
        </button>
      ))}
    </div>
  );
}

/** How a dot on the graph shows its checks, each with a small merge in the graph's colours. */
function CiDotPicker({ value, lanes, onChange }: { value: CiDots; lanes: string[]; onChange: (value: CiDots) => void }) {
  const style = { ["--lane" as string]: lanes[0], ["--lane-2" as string]: lanes[1] ?? lanes[0] };
  return (
    <div className="lane-picker" role="radiogroup" aria-label="Checks on dots" onKeyDown={arrowKeys}>
      {CI_DOTS.map((look) => (
        <button
          key={look}
          role="radio"
          aria-checked={value === look}
          tabIndex={value === look ? 0 : -1}
          className={`lane-choice${value === look ? " chosen" : ""}`}
          onClick={() => onChange(look)}
        >
          <span className="ci-dot-sample" aria-hidden style={style}>
            <span className="ci-dot-sample-line" />
            <span className="ci-dot-sample-branch" />
            <span className="ci-dot-sample-node" />
            <span
              className={`graph-ci success${look === "beside" ? "" : ` on-dot ${look}`}`}
              style={{ left: "var(--sample-x)", ["--ci-offset" as string]: look === "beside" ? "3.5px" : "0px" }}
            />
          </span>
          <span>{CI_DOT_LABELS[look]}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Your own lane colours: click one to change it, drag it (or Alt+← →) to move it, × to take
 * it out, + to add one. The branches take them in this order.
 */
function LaneEditor({ colors, onChange }: { colors: string[]; onChange: (colors: string[]) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [lifted, setLifted] = useState<number | null>(null);
  // A drag that moved a colour: the click ending it doesn't open the colour picker.
  const dragged = useRef(false);
  const set = (index: number, color: string) => onChange(colors.map((each, i) => (i === index ? color : each)));

  const startDrag = (index: number, event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    const start = { x: event.clientX, y: event.clientY };
    let order = colors;
    let at = index;
    let moving = false;
    dragged.current = false;
    const move = (e: PointerEvent) => {
      if (!moving) {
        // A few pixels first, so a click is still a click.
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
        moving = true;
        dragged.current = true;
        setLifted(at);
      }
      // The new place: the swatch nearest the pointer (they wrap onto more rows).
      const swatches = [...(row.current?.querySelectorAll(".lane-editor-swatch") ?? [])];
      let target = at;
      let nearest = Infinity;
      swatches.forEach((swatch, i) => {
        const rect = swatch.getBoundingClientRect();
        const distance = Math.hypot(rect.left + rect.width / 2 - e.clientX, rect.top + rect.height / 2 - e.clientY);
        if (distance < nearest) {
          nearest = distance;
          target = i;
        }
      });
      if (target !== at) {
        order = moved(order, at, target);
        at = target;
        setLifted(target);
        onChange(order);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setLifted(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  // Alt+← → moves the colour with the focus, which stays on it.
  const moveWithKeys = (index: number, event: KeyboardEvent) => {
    const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : 0;
    if (!event.altKey || step === 0) return;
    event.preventDefault();
    const to = index + step;
    if (to < 0 || to >= colors.length) return;
    onChange(moved(colors, index, to));
    requestAnimationFrame(() => row.current?.querySelectorAll<HTMLInputElement>(".lane-editor-swatch input")[to]?.focus());
  };

  return (
    <div className={`lane-editor${lifted !== null ? " dragging" : ""}`} ref={row}>
      {colors.map((color, index) => (
        <span
          key={index}
          className={`lane-editor-swatch${lifted === index ? " lifted" : ""}`}
          onPointerDown={(event) => startDrag(index, event)}
          // WebKit (the Mac app's window) drags a colour out of a colour picker by itself, and
          // drops it onto another, copying it: the drag here moves it instead.
          onDragStart={(event) => event.preventDefault()}
          onClickCapture={(event) => {
            if (!dragged.current) return;
            dragged.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <label style={{ background: color }} title={`Lane ${index + 1}: ${color}. Click to change it, drag to move it (or Alt+← →).`}>
            <input
              type="color"
              value={color}
              aria-label={`Lane ${index + 1} colour (Alt+arrow keys move it)`}
              onChange={(event) => set(index, event.target.value)}
              onKeyDown={(event) => moveWithKeys(index, event)}
            />
          </label>
          {colors.length > 2 && (
            <button
              className="lane-editor-remove"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => onChange(colors.filter((_, i) => i !== index))}
              aria-label={`Remove lane ${index + 1}'s colour`}
              title="Take it out"
            >
              ×
            </button>
          )}
        </span>
      ))}
      {colors.length < MAX_CUSTOM_LANES && (
        <label className="lane-editor-add" title="Add a colour">
          <input
            type="color"
            value="#888888"
            aria-label="Add a lane colour"
            onChange={(event) => onChange([...colors, event.target.value])}
          />
          <PlusIcon size={12} />
        </label>
      )}
    </div>
  );
}

/** Appearance's rows, in groups: the look (theme and colours), the graph, and starting over. */
export interface AppearanceRows {
  look: SettingRow[];
  graph: SettingRow[];
  reset: SettingRow;
}

/** The rows for Appearance and its Graph section. */
export function appearanceRows(stored: Partial<Appearance>, set: (value: Partial<Appearance>) => void, theme: Theme): AppearanceRows {
  const appearance = normalizeAppearance(stored);
  const change = (patch: Partial<Appearance>) => set({ ...appearance, ...patch });
  const changed = JSON.stringify(appearance) !== JSON.stringify(DEFAULT_APPEARANCE);
  const rows: SettingRow[] = [
    {
      kind: "custom",
      label: "Theme",
      hint: appearance.theme === "system" ? `Light or dark with your system (${theme} now).` : undefined,
      content: <ThemePicker value={appearance.theme} onChange={(value) => change({ theme: value })} />,
    },
    {
      kind: "custom",
      label: "Accent colour",
      hint: "Buttons, selections, links, focus and the checked-out branch.",
      content: <AccentPicker value={appearance.accent} onChange={(value) => change({ accent: value })} />,
    },
    {
      kind: "block",
      label: "Branch colours",
      content: (
        <>
          <BlockHeading label="Branch colours" hint="The pictures show your colours as you change them." />
          <BranchWays appearance={appearance} theme={theme} onChange={(branchColours) => change({ branchColours })} />
        </>
      ),
    },
    ...(appearance.branchColours === "own"
      ? [
          {
            kind: "custom" as const,
            label: "Main branch",
            hint: "Its colour, which no other branch takes, and its names.",
            content: (
              <div className="branch-main">
                <NameList names={appearance.mainNames} onChange={(mainNames) => change({ mainNames })} placeholder="Add a name" />
                <ColourSwatch colour={mainColour(appearance, theme)} label="Main's colour" onChange={(mainColour) => change({ mainColour })} />
              </div>
            ),
          },
          {
            kind: "custom" as const,
            label: "Other branches",
            hint: "Each takes one of these, not the one of a branch beside it. A colour too close to main's is left to main.",
            content: (
              <LanePicker
                value={appearance.lanes}
                custom={appearance.customLanes}
                theme={theme}
                onChange={(value) =>
                  change(
                    value === "custom" && appearance.customLanes.length < 2
                      ? // Start your own from the colours you're looking at.
                        { lanes: "custom", customLanes: [...lanePalette(appearance, theme)] }
                      : { lanes: value },
                  )
                }
              />
            ),
          },
          ...(appearance.lanes === "custom"
            ? [
                {
                  kind: "custom" as const,
                  label: "Your graph colours",
                  hint: "Click a colour to change it, or drag it to another place. The branches take them in turn, in light and dark themes alike.",
                  content: <LaneEditor colors={appearance.customLanes} onChange={(colors) => change({ customLanes: colors })} />,
                },
              ]
            : []),
        ]
      : [
          {
            kind: "block" as const,
            label: "Kinds of branches",
            content: (
              <>
                <BlockHeading label="Kinds of branches" hint="A branch takes the colour of the first kind its name fits. * stands for anything." />
                <KindsTable appearance={appearance} theme={theme} change={change} />
              </>
            ),
          },
          {
            kind: "toggle" as const,
            label: "Shades",
            hint: "Branches of one kind side by side in lighter and darker shades of its colour, to tell them apart.",
            value: appearance.shades,
            set: (shades: boolean) => change({ shades }),
          },
        ]),
    {
      kind: "select",
      label: "Commits on the graph",
      hint: "Merges are small dots either way.",
      value: appearance.nodes,
      options: [
        { value: "authors", label: "Their authors' pictures" },
        { value: "dots", label: "Dots" },
      ],
      set: (value) => change({ nodes: value as Appearance["nodes"] }),
    },
    {
      kind: "custom",
      label: "Checks on dots",
      hint: "How a merge shows its checks, and every commit when the graph shows dots. An author's picture has them beside it.",
      content: <CiDotPicker value={appearance.ciDots} lanes={lanePalette(appearance, theme)} onChange={(value) => change({ ciDots: value })} />,
    },
    {
      kind: "custom",
      label: "Graph line bends",
      hint: "How the lines turn from one branch's lane to another's. Mixed turns smoothly to the lane next door and round further; Smooth eases in and out, like Apple's corners.",
      content: <BendPicker value={appearance.curves} lanes={lanePalette(appearance, theme)} onChange={(curves) => change({ curves })} />,
    },
    {
      kind: "select",
      label: "Added and removed lines",
      hint: "Blue and orange are easier to tell apart with red–green colour blindness.",
      value: appearance.diffColors,
      options: [
        { value: "green-red", label: "Green and red" },
        { value: "blue-orange", label: "Blue and orange" },
      ],
      set: (value) => change({ diffColors: value as Appearance["diffColors"] }),
    },
    {
      kind: "custom",
      label: "Checks' colours",
      hint: "Pull requests' badges, the dots on commits, and a commit's or pull request's checks. Pick your own when one is too close to a branch's colour, or to tell them apart more easily.",
      content: <CheckColorsPicker value={appearance.checkColors} theme={theme} onChange={(checkColors) => change({ checkColors })} />,
    },
    {
      kind: "custom",
      label: "Start over",
      hint: "Dark, with the azure accent and vivid graph colours.",
      content: (
        <Button kind="outline" onClick={() => set({})} disabled={!changed}>
          <span className="button-label">Reset appearance</span>
        </Button>
      ),
    },
  ];
  const graph = new Set([
    "Branch colours",
    "Main branch",
    "Other branches",
    "Your graph colours",
    "Kinds of branches",
    "Shades",
    "Commits on the graph",
    "Checks on dots",
    "Graph line bends",
  ]);
  return {
    look: rows.filter((row) => !graph.has(row.label) && row.label !== "Start over"),
    graph: rows.filter((row) => graph.has(row.label)),
    reset: rows[rows.length - 1],
  };
}
