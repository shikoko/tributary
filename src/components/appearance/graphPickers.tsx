// Appearance's pickers for how the graph draws: its line bends, and where a commit's checks show on its dot.
import { useEffect, useRef } from "react";
import { CI_DOTS, CURVE_STYLES, type CiDots, type CurveStyle } from "../../lib/appearance";
import { canvasScale } from "../../lib/platform";
import { turn } from "../graphPainter";
import { t } from "../../i18n";
import { arrowKeys } from "./colourPickers";

const CI_DOT_LABELS: Record<CiDots, string> = { beside: t("appearanceRows.beside"), ringed: t("appearanceRows.ringed"), halo: t("appearanceRows.halo"), filled: t("appearanceRows.filled") };

const BEND_LABELS: Record<CurveStyle, string> = { mixed: t("appearanceRows.mixed"), round: t("appearanceRows.round"), smooth: t("appearanceRows.smooth"), tight: t("appearanceRows.tight"), sweep: t("appearanceRows.sweep") };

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
export function BendPicker({ value, lanes, onChange }: { value: CurveStyle; lanes: string[]; onChange: (value: CurveStyle) => void }) {
  return (
    <div className="lane-picker" role="radiogroup" aria-label={t("appearanceRows.graphLineBends")} onKeyDown={arrowKeys}>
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
export function CiDotPicker({ value, lanes, onChange }: { value: CiDots; lanes: string[]; onChange: (value: CiDots) => void }) {
  const style = { ["--lane" as string]: lanes[0], ["--lane-2" as string]: lanes[1] ?? lanes[0] };
  return (
    <div className="lane-picker" role="radiogroup" aria-label={t("appearanceRows.checksOnDots")} onKeyDown={arrowKeys}>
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
