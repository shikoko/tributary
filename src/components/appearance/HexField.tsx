import { useEffect, useState } from "react";
import { parseHex, toHex } from "../../lib/colourMath";

/** A colour typed as `#rrggbb` (or `rrggbb`, or `#rgb`): applied once it's a whole colour. */
export function HexField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (text: string) => {
    const rgb = parseHex(text);
    if (rgb) onChange(toHex(rgb));
    else setDraft(value);
  };
  return (
    <input
      className="hex-field mono"
      value={draft}
      spellCheck={false}
      maxLength={7}
      aria-label={label}
      onChange={(event) => {
        setDraft(event.target.value);
        // Applied as soon as it's six digits, without waiting for Enter.
        if (/^#?[0-9a-f]{6}$/i.test(event.target.value.trim())) commit(event.target.value);
      }}
      onBlur={() => commit(draft)}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit(draft);
        if (event.key === "Escape" && draft !== value) {
          event.stopPropagation();
          setDraft(value);
        }
      }}
    />
  );
}
