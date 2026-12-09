import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "./ui/Button";

interface Props {
  /** What the fields are for, for screen readers: "Edit the commit's message". */
  label: string;
  summary: string;
  body: string;
  /** Under the fields: what saving does. */
  note: string;
  /** The save button's words: "Save message". */
  saveLabel: string;
  /** Whether it can be saved as it starts (a squash), or only once it's changed (a new message). */
  savedAsIs?: boolean;
  busy: boolean;
  onSave: (message: string) => void;
  onCancel: () => void;
}

/**
 * A commit's message, to write: its summary and description, as in the commit box, in the
 * details panel. Ctrl+Enter (⌘↩) saves it and Esc cancels.
 */
export function MessageEditor(props: Props) {
  const [summary, setSummary] = useState(props.summary);
  const [description, setDescription] = useState(props.body);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const changed = summary.trim() !== props.summary.trim() || description.trim() !== props.body.trim();
  const ready = summary.trim() !== "" && (changed || props.savedAsIs === true) && !props.busy;
  const save = () => {
    if (ready) props.onSave(description.trim() ? `${summary.trim()}\n\n${description.trim()}` : summary.trim());
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      props.onCancel();
    }
  };
  // As long as the message, up to a point: a squash's lists the commits in it.
  const rows = Math.min(10, Math.max(4, description.split("\n").length + 1));
  return (
    <div className="message-edit" role="group" aria-label={props.label} onKeyDown={onKeyDown}>
      <div className="summary-field">
        <input
          ref={input}
          className="text-input"
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          placeholder="Commit summary"
          aria-label="Commit summary"
          spellCheck
        />
        {summary.length > 0 && (
          <span
            className={`summary-count${summary.length > 72 ? " over" : summary.length > 50 ? " long" : ""}`}
            title="Summaries up to 50 characters (72 at most) show in full in most places"
          >
            {summary.length}
          </span>
        )}
      </div>
      <textarea
        className="text-input"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="Description (optional)"
        aria-label="Commit description"
        rows={rows}
        spellCheck
      />
      <p className="message-edit-note">{props.note}</p>
      <div className="message-edit-buttons">
        <Button kind="secondary" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button kind="primary" onClick={save} disabled={!ready}>
          {props.saveLabel}
        </Button>
      </div>
    </div>
  );
}
