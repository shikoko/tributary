// The Share button by the name of a theme of yours: its colours as text to paste somewhere, or
// as a file to send.
import { useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { saveThemeFile } from "../../api";
import { t } from "../../i18n";
import { copyText } from "../../lib/clipboard";
import { isThemeFile, THEME_FILE, themeFileName, themeText } from "../../lib/themes/text";
import type { OwnTheme } from "../../lib/themes/types";
import { ContextMenu, type MenuAnchor } from "../ContextMenu";
import { CopyIcon, FileIcon, ShareIcon, WarningIcon } from "../Icons";
import type { ToastMessage } from "../Toast";
import { Button } from "../ui/Button";

interface Props {
  theme: OwnTheme;
  notify: (toast: ToastMessage) => void;
}

/** Ask where to save the theme, and save it there. */
async function exportTheme(theme: OwnTheme, name: string, notify: Props["notify"]) {
  try {
    const file = await save({ title: t("themes.exportName", { name }), defaultPath: themeFileName(name), filters: [{ name: t("themes.tributaryThemes"), extensions: [THEME_FILE] }] });
    if (!file) return;
    // Linux keeps a name typed without the ending as it is.
    await saveThemeFile(isThemeFile(file) ? file : `${file}.${THEME_FILE}`, themeText(theme));
    notify({ text: t("themes.exportedName", { name }) });
  } catch (error) {
    notify({ text: String(error), icon: <WarningIcon size={14} /> });
  }
}

export function ShareTheme({ theme, notify }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const name = theme.name || t("themes.yourTheme");
  return (
    <>
      <Button ref={button} kind="secondary" size="small" className="theme-share" aria-haspopup="menu" aria-expanded={anchor !== null} onClick={() => setAnchor(button.current && { element: button.current, align: "right" })}>
        <ShareIcon size={13} />
        {t("themes.share")}
      </Button>
      {anchor && (
        <ContextMenu
          x={0}
          y={0}
          anchor={anchor}
          items={[
            { label: t("themes.copyAsText"), icon: <CopyIcon />, onSelect: () => void copyText(themeText(theme)).then(() => notify({ text: t("themes.copiedName", { name }) })) },
            { label: t("themes.exportToAFile"), icon: <FileIcon />, onSelect: () => void exportTheme(theme, name, notify) },
          ]}
          onClose={() => {
            setAnchor(null);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
