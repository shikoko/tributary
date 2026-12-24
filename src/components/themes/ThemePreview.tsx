// The Themes window's preview: a small Tributary in the theme's colours. Every colour of a theme
// is somewhere in its two scenes, and clicking a part of it finds the ones that part uses.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { lookStyle } from "../../lib/themes/look";
import type { Look } from "../../lib/themes/types";
import { t } from "../../i18n";
import { HistoryScene, type HistoryLook } from "./HistoryScene";
import { coloursAt, drawnIn, paint, partAt } from "./paint";
import { PartsScene } from "./PartsScene";
import { SceneText } from "./SceneText";

export type SceneId = "history" | "parts";
export const SCENES: { id: SceneId; name: string }[] = [
  { id: "history", name: t("themes.history") },
  { id: "parts", name: t("themes.buttonsAndMessages") },
];

/** The width it's laid out for: with less room, it's drawn smaller rather than cut off. */
const WIDTH = 620;
/** The same, for the commits alone. */
const LIST_WIDTH = 380;

interface Props {
  look: Look;
  scene?: SceneId;
  /** A colour to light up, wherever it's used. */
  lit?: string | null;
  /** The colours of the part that was clicked. Without it, it's only to look at. */
  onPick?: (roles: string[]) => void;
  history?: HistoryLook;
}

export function ThemePreview({ look, scene = "history", lit = null, onPick, history }: Props) {
  const width = history?.listOnly ? LIST_WIDTH : WIDTH;
  const frame = useRef<HTMLDivElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const fit = () => setScale(Math.min(1, (element.clientWidth || width) / width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width]);
  useEffect(() => {
    const parts = lit && inside.current ? drawnIn(inside.current, lit) : [];
    for (const part of parts) part.setAttribute("data-lit", "");
    return () => parts.forEach((part) => part.removeAttribute("data-lit"));
  }, [lit, scene]);

  // The part under the pointer has a line around it: that's what a click would find.
  const aimed = useRef<Element | null>(null);
  const aim = (part: Element | null) => {
    if (aimed.current === part) return;
    aimed.current?.removeAttribute("data-aim");
    part?.setAttribute("data-aim", "");
    aimed.current = part;
  };
  const style = useMemo(() => ({ ...lookStyle(look), ...(scale < 1 && { width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})` }) }) as CSSProperties, [look, scale]);
  return (
    <div
      ref={frame}
      className="theme-preview"
      aria-hidden
      onPointerMove={(event: PointerEvent) => onPick && aim(partAt(event.target as Element))}
      onPointerLeave={() => aim(null)}
      onClick={(event) => {
        const roles = coloursAt(event.target as Element);
        if (roles.length > 0) onPick?.(roles);
      }}
    >
      <div ref={inside} className="theme-scene" style={style}>
        <div className="theme-scene-bar" {...paint({ fill: "--chrome", line: "--border" })}>
          <span className="theme-scene-tab" {...paint({ ink: "--text", fill: "--bg" })}>
            <SceneText>{"notebook"}</SceneText>
          </span>
          <span className="theme-scene-tab" {...paint({ ink: "--text-muted", fill: "--chrome-raised" })}>
            <SceneText>{"studio"}</SceneText>
          </span>
          <span className="theme-scene-tab" {...paint({ ink: "--text-muted", fill: "--chrome-hover" })}>
            <SceneText>{"website"}</SceneText>
          </span>
          <span className="theme-scene-grow" />
          <span className="theme-scene-button" {...paint({ ink: "--text-secondary", fill: "--bg-raised", line: "--border-strong" })}>
            <SceneText>{t("toolbar.fetch")}</SceneText>
          </span>
          <span className="theme-scene-button" {...paint({ ink: "--on-accent-fill", fill: "--accent-fill", to: "--accent-fill-2", line: "--accent-fill" })}>
            <SceneText>{t("common.push")} 2</SceneText>
          </span>
        </div>
        {scene === "history" ? <HistoryScene {...history} /> : <PartsScene />}
      </div>
    </div>
  );
}
