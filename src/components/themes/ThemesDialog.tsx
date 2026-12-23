// The Themes window (Settings → Appearance, the View menu and the View panel): every theme on the
// left, a large preview in the middle, and on the right every colour, to change. What's chosen
// or changed is in use straight away, in the window behind it too.
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { normalizeAppearance, type Appearance, type Theme } from "../../lib/appearance";
import { BUILT_IN } from "../../lib/themes/builtIn";
import { canAdd, isChosen } from "../../lib/themes/change";
import { kindOf, lookOf, lookStyle, themeFor } from "../../lib/themes/look";
import { t } from "../../i18n";
import { arrowKeys } from "../appearance/arrowKeys";
import { Dialog } from "../Dialog";
import { CheckIcon, MoonIcon, PencilIcon, PlusIcon, PointerIcon, SunIcon } from "../Icons";
import { SwitchHighlight } from "../SwitchHighlight";
import { ThemeEditor } from "./ThemeEditor";
import { ThemeChip } from "./ThemePicture";
import { SCENES, ThemePreview, type SceneId } from "./ThemePreview";
import { FollowSystem, listedThemes, type ListedTheme } from "./ThemeTiles";
import { useThemeEdits } from "./useThemeEdits";

interface Props {
  stored: Partial<Appearance>;
  /** Whether the window is dark or light now. */
  theme: Theme;
  onChange: (appearance: Appearance) => void;
  onClose: () => void;
}

export function ThemesDialog({ stored, theme, onChange, onClose }: Props) {
  const appearance = useMemo(() => normalizeAppearance(stored), [stored]);
  const edits = useThemeEdits(appearance, theme, onChange);
  const { id, own } = edits;
  /** The theme pointed at in the list, which the preview shows meanwhile. */
  const [pointed, setPointed] = useState<string | null>(null);
  const [scene, setScene] = useState<SceneId>("history");
  const [lit, setLit] = useState<string | null>(null);
  const [found, setFound] = useState<string[] | null>(null);
  const middle = useRef<HTMLDivElement>(null);
  const following = appearance.theme === "system";

  /** Turn to the scene a colour is in, if it isn't in this one. */
  const show = (role: string) => {
    const shown = middle.current?.querySelector(`[data-ink~="${role}"], [data-fill~="${role}"], [data-line~="${role}"]`);
    if (!shown) setScene(scene === "history" ? "parts" : "history");
    setLit(role);
  };
  // The window itself keeps the colours a theme of yours started with, so its words and buttons
  // can be read whatever is done to them.
  const steady = useMemo(() => lookStyle(lookOf(appearance, own?.start ?? id)) as CSSProperties, [appearance, own?.start, id]);

  const themes = listedThemes(appearance);
  const list = (title: string, icon: ReactNode, those: ListedTheme[]) => (
    <>
      <h3>
        {icon}
        <span title={title}>{title}</span>
      </h3>
      {those.map(({ id: one, name, by }) => {
        const used = following && isChosen(appearance, one);
        return (
          <button
            key={one}
            role="radio"
            aria-checked={one === id}
            tabIndex={one === id ? 0 : -1}
            className={`theme-item${one === id ? " selected" : ""}`}
            aria-label={by ? `${by} ${name}` : name}
            title={used ? (kindOf(appearance, one) === "dark" ? t("themes.usedWhenDark") : t("themes.usedWhenLight")) : undefined}
            onPointerEnter={() => setPointed(one)}
            onPointerLeave={() => setPointed(null)}
            onClick={() => {
              setPointed(null);
              edits.choose(one);
            }}
          >
            <ThemeChip look={lookOf(appearance, one)} />
            <span className="theme-item-name">
              <span>{name}</span>
              {by && <small>{by}</small>}
            </span>
            {used && <CheckIcon size={12} />}
          </button>
        );
      })}
    </>
  );
  const builtIn = (dark: boolean) => BUILT_IN.filter((one) => one.dark === dark);

  return (
    <Dialog title={t("themes.themes")} className="themes-dialog" style={steady} closable onCancel={onClose}>
      <div className="themes-follow">
        <FollowSystem appearance={appearance} theme={theme} onChange={(next) => edits.change({ appearance: next, id: following ? themeFor(next, theme) : id })} />
      </div>
      <div className="themes-body">
        <div className="themes-list" role="radiogroup" aria-label={t("themes.themes")} onKeyDown={arrowKeys}>
          {list(following ? t("themes.whenYourSystemIsLight") : t("themes.light"), <SunIcon size={12} />, builtIn(false))}
          {list(following ? t("themes.whenYourSystemIsDark") : t("themes.dark"), <MoonIcon size={12} />, builtIn(true))}
          {list(t("themes.yours"), <PencilIcon size={12} />, themes.slice(BUILT_IN.length))}
          <button className="theme-new" disabled={!canAdd(appearance)} onClick={edits.copy}>
            <PlusIcon size={12} />
            <span className="button-label">{t("themes.newTheme")}</span>
          </button>
        </div>
        <div ref={middle} className="themes-middle">
          <div className="diff-switch" role="group" aria-label={t("themes.preview")}>
            <SwitchHighlight on={scene} />
            {SCENES.map(({ id: one, name }) => (
              <button key={one} className={scene === one ? "selected" : undefined} aria-pressed={scene === one} onClick={() => setScene(one)}>
                <span className="button-label">{name}</span>
              </button>
            ))}
          </div>
          <ThemePreview look={lookOf(appearance, pointed ?? id)} scene={scene} lit={lit} onPick={setFound} />
          <p className="themes-hint">
            <PointerIcon size={12} />
            <span>{t("themes.clickAnyPartOfThePreview")}</span>
          </p>
        </div>
        <ThemeEditor appearance={appearance} edits={edits} found={found} onCloseFound={() => setFound(null)} onPoint={setLit} onShow={show} />
      </div>
    </Dialog>
  );
}
