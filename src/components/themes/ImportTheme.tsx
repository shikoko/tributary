// Bringing in a theme someone shared: Import… under the themes, the window to paste its text
// in, and the question over the preview before it's added.
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { SharedTheme, SharedThemes } from "../../app/useSharedThemes";
import { t } from "../../i18n";
import { THEME_FILE, type ThemeProblem } from "../../lib/themes/text";
import { ContextMenu } from "../ContextMenu";
import { Dialog } from "../Dialog";
import { DownloadIcon, FileIcon, NotesIcon } from "../Icons";
import { Button } from "../ui/Button";

interface ImportProps {
  shared: SharedThemes;
  /** Open the window to paste a theme's text in. */
  onPaste: () => void;
}

export function ImportTheme({ shared, onPaste }: ImportProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const choose = async () => {
    // As text too: some sites (GitHub's issues, for one) only take files with an ending they know.
    const files = await open({ title: t("themes.importATheme"), multiple: true, directory: false, filters: [{ name: t("themes.tributaryThemes"), extensions: [THEME_FILE, "json", "txt"] }] });
    if (files) await shared.openFiles(files);
  };
  return (
    <>
      <button ref={button} className="theme-new" aria-haspopup="menu" aria-expanded={at !== null} onClick={() => setAt(button.current?.getBoundingClientRect() ?? null)}>
        <DownloadIcon size={12} />
        <span className="button-label">{t("themes.import")}</span>
      </button>
      {at && (
        <ContextMenu
          x={at.left}
          y={at.bottom + 4}
          above={at.top - 4}
          items={[
            { label: t("themes.fromAFile"), icon: <FileIcon />, onSelect: () => void choose() },
            { label: t("themes.fromText"), icon: <NotesIcon />, onSelect: onPaste },
          ]}
          onClose={() => {
            setAt(null);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}

interface TextProps {
  shared: SharedThemes;
  style: CSSProperties;
  onClose: () => void;
}

/** Where a theme's text is pasted. It closes by itself once there's a theme in it. */
export function ThemeTextDialog({ shared, style, onClose }: TextProps) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<ThemeProblem | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // Not autoFocus: the dialog would take the field for what had the focus before it, and has to
  // give it back to.
  useEffect(() => field.current?.focus(), []);
  return (
    <Dialog
      title={t("themes.importATheme")}
      style={style}
      error={problem && (problem === "newer" ? t("themes.madeWithANewerVersion") : t("themes.thatIsntATheme"))}
      onCancel={onClose}
      buttons={
        <Button kind="secondary" onClick={onClose}>
          {t("common.cancel")}
        </Button>
      }
    >
      <p>{t("themes.pasteTheTextOfATheme")}</p>
      <textarea
        ref={field}
        className="text-input theme-text"
        rows={8}
        value={text}
        aria-label={t("themes.themesText")}
        spellCheck={false}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const wrong = next.trim() ? shared.openText(next) : null;
          setProblem(wrong);
          if (next.trim() && !wrong) onClose();
        }}
      />
    </Dialog>
  );
}

interface QuestionProps {
  shared: SharedTheme;
  /** The name of the theme of yours that's the same as it, if there's one. */
  same: string | null;
  onAdd: () => void;
  onCancel: () => void;
}

/** Over the preview of a theme that isn't yours yet: whether to add it. */
export function AddQuestion({ shared, same, onAdd, onCancel }: QuestionProps) {
  const add = useRef<HTMLButtonElement>(null);
  const question = useId();
  // Once a window it was pasted in has closed, and given the focus back.
  useEffect(() => add.current?.focus(), [shared]);
  return (
    <div className="theme-question" role="group" aria-labelledby={question}>
      <span className="theme-question-text">
        <strong id={question}>{same === null ? t("themes.addNameToYourThemes", { name: shared.theme.name || t("themes.yourTheme") }) : t("themes.youAlreadyHaveThisTheme", { name: same })}</strong>
        <small title={shared.file ?? undefined}>{shared.file === null ? t("themes.fromTheTextYouPasted") : t("themes.fromTheFile", { file: shared.file })}</small>
      </span>
      <Button kind="secondary" onClick={onCancel}>
        {t("common.cancel")}
      </Button>
      <Button ref={add} kind="primary" onClick={onAdd}>
        {same === null ? t("themes.add") : t("themes.apply")}
      </Button>
    </div>
  );
}
