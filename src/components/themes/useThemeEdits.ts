// Changing themes in the Themes window, a step at a time, with undo.
import { useCallback, useRef, useState } from "react";
import type { Appearance, Theme } from "../../lib/appearance";
import { chooseTheme, copyTheme, removeTheme, type Changed } from "../../lib/themes/change";
import { kindOf, ownTheme, themeFor } from "../../lib/themes/look";

/** How many steps can be undone. */
const MAX_STEPS = 100;
/** Changes to the same colour this close together (dragging in its picker, say) are one step. */
const SAME_STEP_MS = 1500;

interface Step {
  appearance: Appearance;
  id: string;
}

/**
 * The theme being looked at, and what can be done to it. `appearance` is what's in use, and each
 * change goes straight to it (`onChange`), so the window behind shows it too.
 */
export function useThemeEdits(appearance: Appearance, theme: Theme, onChange: (appearance: Appearance) => void) {
  const [chosen, setId] = useState(() => themeFor(appearance, theme));
  // One of yours that's gone: the theme in its place.
  const id = chosen.startsWith("own-") && !ownTheme(appearance, chosen) ? themeFor(appearance, theme) : chosen;
  const [steps, setSteps] = useState<Step[]>([]);
  const last = useRef({ what: "", at: 0 });

  /** Make a change. `what` says what it's to, so a run of changes to one thing is undone together. */
  const change = useCallback(
    (next: Changed, what = "") => {
      const now = Date.now();
      const same = what !== "" && last.current.what === what && now - last.current.at < SAME_STEP_MS;
      last.current = { what, at: now };
      if (!same) setSteps((before) => [...before.slice(1 - MAX_STEPS), { appearance, id }]);
      setId(next.id);
      onChange(next.appearance);
    },
    [appearance, id, onChange],
  );

  return {
    /** The theme being looked at. */
    id,
    own: ownTheme(appearance, id),
    change,
    choose: (to: string) => change({ appearance: chooseTheme(appearance, to), id: to }),
    copy: () => change(copyTheme(appearance, id)),
    remove: () => {
      const next = removeTheme(appearance, id);
      change({ appearance: next, id: themeFor(next, kindOf(appearance, id)) });
    },
    canUndo: steps.length > 0,
    undo: () => {
      const step = steps[steps.length - 1];
      if (!step) return;
      last.current = { what: "", at: 0 };
      setSteps(steps.slice(0, -1));
      setId(step.id);
      onChange(step.appearance);
    },
  };
}

export type ThemeEdits = ReturnType<typeof useThemeEdits>;
