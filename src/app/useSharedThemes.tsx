// Themes other people shared: read from a file (chosen, dropped on the window, or double-clicked)
// or from pasted text, and shown in the Themes window until they're added or not.
import { useCallback, useEffect, useMemo, useState } from "react";
import { onThemesToOpen, readThemeFile, themesToOpen } from "../api";
import { WarningIcon } from "../components/Icons";
import type { ToastMessage } from "../components/Toast";
import { t } from "../i18n";
import { fileNameOf } from "../lib/paths";
import { MAX_THEME_NAME } from "../lib/themes/own";
import { readTheme, themeText, withoutEnding, type ThemeProblem } from "../lib/themes/text";
import type { OwnTheme } from "../lib/themes/types";
import { useSubscription } from "./useWindowEvents";

/** A theme that isn't one of yours yet. */
export interface SharedTheme {
  theme: OwnTheme;
  /** The name of the file it's from; null for one that was pasted. */
  file: string | null;
}

/**
 * The themes waiting to be added, the one to show first. `show` opens the Themes window, and
 * `notify` says what's wrong with a file that can't be read.
 */
export function useSharedThemes(show: () => void, notify: (toast: ToastMessage) => void) {
  const [waiting, setWaiting] = useState<SharedTheme[]>([]);

  /** Show these, before any that were waiting. Opening one again doesn't make it two. */
  const add = useCallback(
    (found: SharedTheme[]) => {
      if (found.length === 0) return;
      const texts = new Set(found.map(({ theme }) => themeText(theme)));
      setWaiting((before) => [...found, ...before.filter(({ theme }) => !texts.has(themeText(theme)))]);
      show();
    },
    [show],
  );

  const openFiles = useCallback(
    async (paths: string[]) => {
      const found: SharedTheme[] = [];
      for (const path of paths) {
        const file = fileNameOf(path);
        let wrong: string | null = null;
        try {
          const theme = readTheme(await readThemeFile(path));
          if (theme === "notATheme") wrong = t("themes.fileIsntATheme", { file });
          else if (theme === "newer") wrong = t("themes.madeWithANewerVersion");
          else found.push({ theme: theme.name ? theme : { ...theme, name: withoutEnding(file).slice(0, MAX_THEME_NAME) }, file });
        } catch (error) {
          wrong = String(error);
        }
        if (wrong) notify({ text: wrong, icon: <WarningIcon size={14} /> });
      }
      add(found);
    },
    [add, notify],
  );

  /** Show the theme in pasted text. Gives back what's wrong with the text, if there's none in it. */
  const openText = useCallback(
    (text: string): ThemeProblem | null => {
      const theme = readTheme(text);
      if (typeof theme === "string") return theme;
      add([{ theme, file: null }]);
      return null;
    },
    [add],
  );

  // The ones Tributary was started with, and those double-clicked since.
  const ask = useCallback(() => {
    themesToOpen()
      .then(openFiles)
      .catch(() => {});
  }, [openFiles]);
  useEffect(ask, [ask]);
  useSubscription(() => onThemesToOpen(ask));

  const next = waiting[0] ?? null;
  return useMemo(
    () => ({
      next,
      openFiles,
      openText,
      /** The first one was added, or isn't wanted: on to the one after it. */
      done: () => setWaiting((before) => before.slice(1)),
      /** None of them is wanted. */
      clear: () => setWaiting([]),
    }),
    [next, openFiles, openText],
  );
}

export type SharedThemes = ReturnType<typeof useSharedThemes>;
