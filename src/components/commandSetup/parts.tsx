// The parts every screen of a custom command's setup shares: its question, a way back, and what's wrong.
import { useEffect, useRef, type ReactNode } from "react";
import { type CommandStep } from "../../lib/customCommands";
import { ChevronLeftIcon, WarningIcon } from "../Icons";
import { t } from "../../i18n";

export const STEP_LABELS: Record<CommandStep, () => string> = {
  kind: () => t("commandSetup.whatItDoes"),
  what: () => t("commandSetup.whatItRuns"),
  places: () => t("commandSetup.whereYouStartIt"),
  name: () => t("commandSetup.name"),
};

/** "‹ Custom commands": back where the page came from. */
export function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="setup-back" onClick={onClick}>
      <ChevronLeftIcon size={12} />
      <span className="button-label">{label}</span>
    </button>
  );
}

/** Why it can't go on, under the screen. */
export function Problem({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="setup-problem" role="alert">
      <WarningIcon size={14} />
      <span>{text}</span>
    </div>
  );
}

/** The question a step asks, and a line about it: the screen's heading, focused when it's shown. */
export function Question({ title, hint, focus }: { title: string; hint?: ReactNode; focus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) heading.current?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <div className="setup-question">
      <h3 ref={heading} tabIndex={-1}>
        {title}
      </h3>
      {hint && <p>{hint}</p>}
    </div>
  );
}
