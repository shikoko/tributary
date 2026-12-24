// The Themes window's right side: the theme's name, the colours that were clicked in the
// preview, the few main ones and every other one, in groups.
import { useMemo, useState } from "react";
import type { Appearance } from "../../lib/appearance";
import { BUILT_IN, builtIn } from "../../lib/themes/builtIn";
import { canAdd, changeColour, changeMain, colourOf, fixColours, hardToRead, isChanged, putAllBack, renameTheme } from "../../lib/themes/change";
import { GROUPS, groupOf, MAIN_COLOURS } from "../../lib/themes/roles";
import { MAX_OWN_THEMES, MAX_THEME_NAME } from "../../lib/themes/own";
import { t } from "../../i18n";
import { ChevronRightIcon, CloseIcon, PointerIcon, SearchIcon, UndoIcon, WarningIcon } from "../Icons";
import type { ToastMessage } from "../Toast";
import { Button } from "../ui/Button";
import { ColourRow } from "./ColourRow";
import { colourName, GROUP_NAMES, MAIN_NAMES } from "./names";
import { ShareTheme } from "./ShareTheme";
import type { ThemeEdits } from "./useThemeEdits";

/** As many of a group's colours as its strip shows. */
const STRIP = 9;

/** A built-in theme's whole name: "Catppuccin Mocha". */
export const fullName = ({ by, name }: { by?: string; name: string }) => (by ? `${by} ${name}` : name);

interface Props {
  appearance: Appearance;
  edits: ThemeEdits;
  /** The colours of the part of the preview that was clicked. */
  found: string[] | null;
  onCloseFound: () => void;
  /** Light up a colour in the preview, or (null) none. */
  onPoint: (role: string | null) => void;
  /** Make sure the preview shows a colour. */
  onShow: (role: string) => void;
  /** Someone else's theme, shown before it's added: its colours can't be changed yet. */
  pending: boolean;
  notify: (toast: ToastMessage) => void;
}

export function ThemeEditor({ appearance, edits, found, onCloseFound, onPoint, onShow, pending, notify }: Props) {
  const { id, own, change } = edits;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [find, setFind] = useState("");
  const hard = useMemo(() => (pending ? [] : hardToRead(appearance, id)), [appearance, id, pending]);
  const full = !own && !canAdd(appearance);
  const locked = full || pending;
  const count = own ? Object.keys(own.main).length + Object.keys(own.set).length : 0;

  const row = (role: string, grouped = false) => (
    <ColourRow
      key={role}
      name={colourName(role)}
      group={grouped ? GROUP_NAMES[groupOf(role)] : undefined}
      colour={colourOf(appearance, id, role)}
      changed={isChanged(own, role)}
      onFix={hard.includes(role) ? () => change(fixColours(appearance, id, [role])) : undefined}
      onChange={(colour) => {
        onPoint(null);
        change(changeColour(appearance, id, role, colour), role);
      }}
      onReset={() => change(changeColour(appearance, id, role, null))}
      onPoint={(on) => onPoint(on ? role : null)}
      onOpen={() => onShow(role)}
    />
  );
  const looking = find.trim().toLowerCase();
  const matches = looking ? GROUPS.flatMap((group) => group.roles.filter((role) => `${colourName(role)} ${GROUP_NAMES[group.id]}`.toLowerCase().includes(looking))) : [];

  return (
    <div className="theme-editor">
      <div className="theme-editor-head">
        {own && pending ? (
          <>
            <strong>{own.name || t("themes.yourTheme")}</strong>
            <span className="theme-editor-from">{count > 0 ? t("themes.startedFromNameWithCountChanged", { count, name: fullName(builtIn(own.start)) }) : t("themes.startedFromName", { name: fullName(builtIn(own.start)) })}</span>
          </>
        ) : own ? (
          <>
            <span className="theme-editor-name">
              <input className="theme-name" value={own.name} maxLength={MAX_THEME_NAME} spellCheck={false} aria-label={t("themes.themeName")} placeholder={t("themes.yourTheme")} onChange={(event) => change({ appearance: renameTheme(appearance, id, event.target.value), id }, "name")} />
              <ShareTheme theme={own} notify={notify} />
            </span>
            <span className="theme-editor-from">
              <span>{t("themes.startedFromName", { name: fullName(builtIn(own.start)) })}</span>
              <button className="link-button theme-delete" onClick={edits.remove}>
                {t("themes.deleteThisTheme")}
              </button>
            </span>
          </>
        ) : (
          <>
            <strong>{fullName(BUILT_IN.find((theme) => theme.id === id) ?? BUILT_IN[0])}</strong>
            <span className="theme-editor-from">{full ? t("themes.youHaveAllTheThemesThereCan", { count: MAX_OWN_THEMES }) : t("themes.changeAnyColourToMakeYour")}</span>
          </>
        )}
      </div>
      {/* With nothing in it to stop at, the list itself takes the focus, for the keys that scroll it. */}
      <div className="theme-editor-colours" {...(locked ? { tabIndex: 0, role: "group", "aria-label": t("themes.everyColour") } : {})}>
        <fieldset disabled={locked}>
          {hard.length > 0 && (
            <div className="theme-hard" role="status">
              <WarningIcon size={14} />
              <span>{t("themes.coloursAreHardToRead", { count: hard.length })}</span>
              <Button kind="outline" size="small" onClick={() => change(fixColours(appearance, id, hard))}>
                {hard.length === 1 ? t("themes.fix") : t("themes.fixAll")}
              </Button>
            </div>
          )}
          {found && (
            <section className="theme-found" aria-label={t("themes.whatYouClicked")}>
              <h3>
                <PointerIcon size={12} />
                <span>{t("themes.whatYouClicked")}</span>
                <Button kind="icon" size="small" aria-label={t("common.close")} title={t("common.close")} onClick={onCloseFound}>
                  <CloseIcon size={11} />
                </Button>
              </h3>
              {found.map((role) => row(role, true))}
            </section>
          )}
          <section aria-label={t("themes.mainColours")}>
            <h3>
              <span>{t("themes.mainColours")}</span>
              <small>{t("themes.theRestFollowThese")}</small>
            </h3>
            {MAIN_COLOURS.map(({ id: main, role }) => (
              <ColourRow
                key={main}
                name={MAIN_NAMES[main]}
                colour={colourOf(appearance, id, role)}
                changed={own?.main[main] !== undefined}
                onChange={(colour) => {
                  onPoint(null);
                  change(changeMain(appearance, id, main, colour), `main ${main}`);
                }}
                onReset={() => change(changeMain(appearance, id, main, null))}
                onPoint={(on) => onPoint(on ? role : null)}
                onOpen={() => onShow(role)}
              />
            ))}
          </section>
          <section aria-label={t("themes.everyColour")}>
            <h3>
              <span>{t("themes.everyColour")}</span>
              <label className="theme-find">
                <SearchIcon size={12} />
                <input value={find} placeholder={t("themes.findAColour")} aria-label={t("themes.findAColour")} spellCheck={false} onChange={(event) => setFind(event.target.value)} />
              </label>
            </h3>
            {looking && matches.length === 0 && <p className="theme-none">{t("themes.noColourHasThatName")}</p>}
            {looking
              ? matches.map((role) => row(role, true))
              : GROUPS.map((group) => {
                  const isOpen = open.has(group.id);
                  const changed = group.roles.filter((role) => isChanged(own, role)).length;
                  const toggle = () => setOpen(new Set(isOpen ? [...open].filter((name) => name !== group.id) : [...open, group.id]));
                  return (
                    <div key={group.id} className={`colour-group${isOpen ? " open" : ""}`}>
                      <button className="colour-group-head" aria-expanded={isOpen} onClick={toggle}>
                        <ChevronRightIcon size={12} />
                        <span className="button-label">{GROUP_NAMES[group.id]}</span>
                        {changed > 0 && <span className="colour-group-changed button-label">{t("themes.countChanged", { count: changed })}</span>}
                        <span className="colour-strip" aria-hidden>
                          {group.roles.slice(0, STRIP).map((role) => (
                            <i key={role} style={{ background: colourOf(appearance, id, role) }} />
                          ))}
                        </span>
                      </button>
                      {isOpen && <div className="colour-group-rows">{group.roles.map((role) => row(role))}</div>}
                    </div>
                  );
                })}
          </section>
        </fieldset>
      </div>
      <div className="theme-editor-foot">
        <Button kind="secondary" size="small" disabled={pending || !edits.canUndo} onClick={edits.undo}>
          <UndoIcon size={13} />
          {t("common.undo")}
        </Button>
        <Button kind="secondary" size="small" disabled={pending || count === 0} onClick={() => change(putAllBack(appearance, id))}>
          {t("themes.putAllBack")}
        </Button>
      </div>
    </div>
  );
}
