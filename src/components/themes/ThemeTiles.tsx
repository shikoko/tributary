// Every theme as a tile with its picture, to switch with a click: in the View panel and in
// Settings → Appearance. In the View panel, resting on a tile tries its theme on the window.
import { useEffect, useRef, type PointerEvent } from "react";
import type { Appearance, Theme } from "../../lib/appearance";
import { BUILT_IN } from "../../lib/themes/builtIn";
import { chooseTheme, followSystem, isChosen } from "../../lib/themes/change";
import { kindOf, lookOf, themeFor } from "../../lib/themes/look";
import { t } from "../../i18n";
import { arrowKeys } from "../appearance/arrowKeys";
import { CheckIcon } from "../Icons";
import { Switch } from "../ui/Switch";
import { ThemePicture } from "./ThemePicture";

/** A theme to choose: Tributary's, or one of yours. */
export interface ListedTheme {
  id: string;
  name: string;
  /** Who made it. */
  by?: string;
}

/** The themes there are: light ones, dark ones, then yours. */
export const listedThemes = (appearance: Appearance): ListedTheme[] => [...BUILT_IN, ...appearance.ownThemes.map((own) => ({ id: own.id, name: own.name || t("themes.yourTheme") }))];

/** How long the pointer rests on a tile before its theme shows: passing over them changes nothing. */
const REST_MS = 120;

interface Props {
  appearance: Appearance;
  /** Whether the window is dark or light now. */
  theme: Theme;
  onChange: (appearance: Appearance) => void;
  /** Show a theme without choosing it, or (null) the chosen one again. */
  onTry?: (id: string | null) => void;
}

/** The switch that follows the system's light and dark, with one theme for each. */
export function FollowSystem({ appearance, theme, onChange }: Pick<Props, "appearance" | "theme" | "onChange">) {
  return (
    <label className="follow-system">
      <span>{t("themes.followTheSystem")}</span>
      <Switch label={t("themes.followTheSystem")} on={appearance.theme === "system"} onChange={(on) => onChange(followSystem(appearance, on, theme))} />
    </label>
  );
}

export function ThemeTiles({ appearance, theme, onChange, onTry }: Props) {
  const inUse = themeFor(appearance, theme);
  // It reacts to the pointer moving, not to tiles arriving under a pointer that's still (when the
  // panel opens or its rows move), which nobody asked for.
  const pending = useRef<{ id: string | null; timer: number }>({ id: null, timer: 0 });
  const rest = (id: string | null) => {
    if (!onTry || pending.current.id === id) return;
    window.clearTimeout(pending.current.timer);
    pending.current = { id, timer: window.setTimeout(() => onTry(id === inUse ? null : id), REST_MS) };
  };
  const latest = useRef(onTry);
  latest.current = onTry;
  useEffect(
    () => () => {
      window.clearTimeout(pending.current.timer);
      latest.current?.(null);
    },
    [],
  );
  const choose = (id: string) => {
    window.clearTimeout(pending.current.timer);
    pending.current = { id, timer: 0 };
    onTry?.(null);
    onChange(chooseTheme(appearance, id));
  };
  return (
    <div
      className="theme-tiles"
      role="radiogroup"
      aria-label={t("themes.themes")}
      onKeyDown={arrowKeys}
      onPointerMove={(event: PointerEvent) => event.pointerType === "mouse" && rest((event.target as Element).closest<HTMLElement>("[data-theme-id]")?.dataset.themeId ?? null)}
      onPointerLeave={() => rest(null)}
    >
      {listedThemes(appearance).map(({ id, name, by }) => {
        const chosen = isChosen(appearance, id);
        const when = appearance.theme !== "system" || !chosen ? undefined : kindOf(appearance, id) === "dark" ? t("themes.usedWhenDark") : t("themes.usedWhenLight");
        return (
          <button key={id} role="radio" aria-checked={id === inUse} tabIndex={id === inUse ? 0 : -1} className={`theme-tile${chosen ? " chosen" : ""}`} data-theme-id={id} title={when} aria-label={by ? `${by} ${name}` : name} onClick={() => choose(id)}>
            <span className="theme-tile-picture">
              <ThemePicture look={lookOf(appearance, id)} />
              {chosen && (
                <span className="theme-tile-tick">
                  <CheckIcon size={11} />
                </span>
              )}
            </span>
            <span className="theme-tile-name">{name}</span>
            {by && <span className="theme-tile-by">{by}</span>}
          </button>
        );
      })}
    </div>
  );
}
