// The Themes window (Settings → Appearance, the View menu and the View panel): every theme on the
// left, a large preview in the middle, and on the right every colour, to change. What's chosen
// or changed is in use straight away, in the window behind it too.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { SharedThemes } from "../../app/useSharedThemes";
import { normalizeAppearance, type Appearance, type Theme } from "../../lib/appearance";
import { BUILT_IN } from "../../lib/themes/builtIn";
import { canAdd, isChosen } from "../../lib/themes/change";
import { kindOf, lookOf, lookStyle, themeFor } from "../../lib/themes/look";
import { addTheme, sameTheme } from "../../lib/themes/merge";
import { t } from "../../i18n";
import { arrowKeys } from "../appearance/arrowKeys";
import { Dialog } from "../Dialog";
import { CheckIcon, MoonIcon, PencilIcon, PlusIcon, PointerIcon, SunIcon } from "../Icons";
import { SwitchHighlight } from "../SwitchHighlight";
import type { ToastMessage } from "../Toast";
import { AddQuestion, ImportTheme, ThemeTextDialog } from "./ImportTheme";
import { ThemeEditor } from "./ThemeEditor";
import { ThemeChip } from "./ThemePicture";
import { SCENES, ThemePreview, type SceneId } from "./ThemePreview";
import { FollowSystem, listedThemes, type ListedTheme } from "./ThemeTiles";
import { useThemeEdits } from "./useThemeEdits";

interface Props {
  stored: Partial<Appearance>;
  /** Whether the window is dark or light now. */
  theme: Theme;
  /** Themes other people shared: the next one shows here, with a question whether to add it. */
  shared: SharedThemes;
  onChange: (appearance: Appearance) => void;
  notify: (toast: ToastMessage) => void;
  onClose: () => void;
}

export function ThemesDialog({ stored, theme, shared, onChange, notify, onClose }: Props) {
  const appearance = useMemo(() => normalizeAppearance(stored), [stored]);
  const edits = useThemeEdits(appearance, theme, onChange);
  const { id, own } = edits;
  /** Someone else's theme, waiting to be added, and the one of yours that's the same, if there's one. */
  const next = shared.next;
  const same = next && sameTheme(appearance, next.theme);
  /** The themes with that one among them, to show it. */
  const all = useMemo(() => (next && !same ? { ...appearance, ownThemes: [...appearance.ownThemes, next.theme] } : appearance), [appearance, next, same]);
  const shown = next ? (same?.id ?? next.theme.id) : id;
  const [pasting, setPasting] = useState(false);
  /** The theme pointed at in the list, which the preview shows meanwhile. */
  const [pointed, setPointed] = useState<string | null>(null);
  const [scene, setScene] = useState<SceneId>("history");
  const [lit, setLit] = useState<string | null>(null);
  const [found, setFound] = useState<string[] | null>(null);
  const middle = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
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

  // Once it's decided, the themes take the focus back from the question.
  const asked = useRef(false);
  useEffect(() => {
    if (next) list.current?.querySelector(".theme-item.pending")?.scrollIntoView?.({ block: "nearest" });
    else if (asked.current) list.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    asked.current = next !== null;
    setPointed(null);
    setFound(null);
  }, [next]);

  const themes = listedThemes(appearance);
  const section = (title: string, icon: ReactNode, those: ListedTheme[]) => (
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
            className={`theme-item${one === shown ? " selected" : ""}`}
            aria-label={by ? `${by} ${name}` : name}
            title={used ? (kindOf(appearance, one) === "dark" ? t("themes.usedWhenDark") : t("themes.usedWhenLight")) : undefined}
            // Moving over it, not it arriving under a pointer that's still (when a menu over it closes).
            onPointerMove={() => setPointed(one)}
            onPointerLeave={() => setPointed(null)}
            onClick={() => {
              setPointed(null);
              shared.clear();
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
    <>
      <Dialog title={t("themes.themes")} className="themes-dialog" style={steady} closable onCancel={onClose}>
        <div className="themes-follow">
          <FollowSystem appearance={appearance} theme={theme} onChange={(next) => edits.change({ appearance: next, id: following ? themeFor(next, theme) : id })} />
        </div>
        <div className="themes-body">
          <div ref={list} className="themes-list" role="radiogroup" aria-label={t("themes.themes")} onKeyDown={arrowKeys}>
            {section(following ? t("themes.whenYourSystemIsLight") : t("themes.light"), <SunIcon size={12} />, builtIn(false))}
            {section(following ? t("themes.whenYourSystemIsDark") : t("themes.dark"), <MoonIcon size={12} />, builtIn(true))}
            {section(t("themes.yours"), <PencilIcon size={12} />, themes.slice(BUILT_IN.length))}
            {next && !same && (
              <div className="theme-item pending selected">
                <ThemeChip look={lookOf(all, shown)} />
                <span className="theme-item-name">
                  <span>{next.theme.name || t("themes.yourTheme")}</span>
                  <small>{t("themes.notAddedYet")}</small>
                </span>
              </div>
            )}
            <button
              className="theme-new"
              disabled={!canAdd(appearance)}
              onClick={() => {
                shared.clear();
                edits.copy();
              }}
            >
              <PlusIcon size={12} />
              <span className="button-label">{t("themes.newTheme")}</span>
            </button>
            <ImportTheme shared={shared} onPaste={() => setPasting(true)} />
          </div>
          <div ref={middle} className="themes-middle">
            {next && (
              <AddQuestion
                shared={next}
                same={same ? same.name || t("themes.yourTheme") : null}
                onAdd={() => {
                  shared.done();
                  edits.change(addTheme(appearance, next.theme));
                }}
                onCancel={shared.done}
              />
            )}
            <div className="diff-switch" role="group" aria-label={t("themes.preview")}>
              <SwitchHighlight on={scene} />
              {SCENES.map(({ id: one, name }) => (
                <button key={one} className={scene === one ? "selected" : undefined} aria-pressed={scene === one} onClick={() => setScene(one)}>
                  <span className="button-label">{name}</span>
                </button>
              ))}
            </div>
            <ThemePreview look={lookOf(all, pointed ?? shown)} scene={scene} lit={lit} onPick={setFound} />
            <p className="themes-hint">
              <PointerIcon size={12} />
              <span>{t("themes.clickAnyPartOfThePreview")}</span>
            </p>
          </div>
          <ThemeEditor
            appearance={all}
            edits={next ? { ...edits, id: shown, own: same ?? next.theme } : edits}
            found={found}
            onCloseFound={() => setFound(null)}
            onPoint={setLit}
            onShow={show}
            pending={next !== null}
            notify={notify}
          />
        </div>
      </Dialog>
      {pasting && <ThemeTextDialog shared={shared} style={steady} onClose={() => setPasting(false)} />}
    </>
  );
}
