import { HexField } from "../appearance/HexField";
import { UndoIcon, WarningIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";

interface Props {
  name: string;
  /** The group it's in, where rows of several groups are together. */
  group?: string;
  /** `#rrggbb` */
  colour: string;
  /** Whether it's your own, not the theme's. */
  changed: boolean;
  /** Set when it's hard to read on what's behind it: makes it readable. */
  onFix?: () => void;
  onChange: (colour: string) => void;
  onReset: () => void;
  /** Pointed at, or not any more: the preview shows where it's used. */
  onPoint: (on: boolean) => void;
  /** Its picker or code is about to be used. */
  onOpen: () => void;
}

/** One colour of a theme: its swatch, which opens the colour picker, its name and its code. */
export function ColourRow({ name, group, colour, changed, onFix, onChange, onReset, onPoint, onOpen }: Props) {
  return (
    <div className={`colour-row${changed ? " changed" : ""}`} onPointerEnter={() => onPoint(true)} onPointerLeave={() => onPoint(false)}>
      <label className="colour-swatch" style={{ background: colour }}>
        <input type="color" value={colour} aria-label={name} onPointerDown={onOpen} onKeyDown={onOpen} onChange={(event) => onChange(event.target.value)} />
      </label>
      <span className="colour-name" title={name}>
        <span>{name}</span>
        {group && <small>{group}</small>}
      </span>
      {onFix && (
        <button className="colour-fix" title={t("themes.hardToReadOnWhatsBehind")} aria-label={t("themes.fixName", { name })} onClick={onFix}>
          <WarningIcon size={11} />
          <span className="button-label">{t("themes.fix")}</span>
        </button>
      )}
      <HexField value={colour} onChange={(next) => next !== colour && onChange(next)} label={t("themes.nameAsACode", { name })} />
      {changed && (
        <Button kind="icon" size="small" className="colour-reset" title={t("themes.backToTheThemes")} aria-label={t("themes.putNameBack", { name })} onClick={onReset}>
          <UndoIcon size={12} />
        </Button>
      )}
    </div>
  );
}
