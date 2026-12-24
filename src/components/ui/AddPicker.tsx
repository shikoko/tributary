// An Add button that opens a list to pick from, found by typing: the repositories a custom
// command is kept to, the branches to protect.
import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { PlusIcon, SearchIcon } from "../Icons";
import { Button } from "./Button";

/** One thing to pick. */
export interface PickerOption {
  key: string;
  label: string;
  icon?: ReactNode;
  /** On the right, quieter, like a folder. */
  detail?: string;
  /** The label, or the detail, is a name from git or the disk: in the code font. */
  code?: { label?: boolean; detail?: boolean };
}

interface Props {
  /** What the button adds, like "Add a branch": the button's name, and the list's window's. */
  name: string;
  /** What the button says, when that's shorter ("Add"). */
  children?: ReactNode;
  size?: "small";
  /** What the box asks for, like "Find a repository". */
  find: string;
  /** What the list is of, for screen readers. */
  listName: string;
  /** What typing `words` finds, in order: Enter picks the first, or the one the arrows are on. */
  options: (words: string) => PickerOption[];
  /** Said when that's nothing. */
  none: (words: string) => string;
  onPick: (key: string) => void;
  /** Under the list, like "Another folder…"; `close` puts the list away. */
  footer?: (close: () => void) => ReactNode;
  /** Told what's typed, when what the options say takes finding out. */
  onFind?: (words: string) => void;
  /** The button, to give the focus to. */
  button?: RefObject<HTMLButtonElement | null>;
}

export function AddPicker({ name, children, size, button, onPick, ...list }: Props) {
  const [adding, setAdding] = useState(false);
  const own = useRef<HTMLButtonElement>(null);
  const addButton = button ?? own;
  const close = () => {
    setAdding(false);
    addButton.current?.focus();
  };
  return (
    <span className="add-picker">
      <Button
        kind="outline"
        size={size}
        ref={addButton}
        aria-label={name}
        aria-haspopup="dialog"
        aria-expanded={adding}
        className={adding ? "open" : undefined}
        // While the list is open, its box keeps the focus, so this closes it rather than opening it again.
        onMouseDown={(event) => adding && event.preventDefault()}
        onClick={() => setAdding(!adding)}
      >
        <PlusIcon size={12} />
        {children ?? name}
      </Button>
      {adding && (
        <PickerList
          {...list}
          name={name}
          onPick={(key) => {
            onPick(key);
            close();
          }}
          onClose={(focus) => (focus ? close() : setAdding(false))}
        />
      )}
    </span>
  );
}

/** The list itself, for a button of another kind. `onClose` says whether the focus goes back to the button. */
export function PickerList({
  name,
  find,
  listName,
  options,
  none,
  footer,
  onFind,
  onPick,
  onClose,
}: Pick<Props, "name" | "find" | "listName" | "options" | "none" | "footer" | "onFind" | "onPick"> & { onClose: (focus: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const words = query.trim();
  const found = options(words);
  const move = (index: number) => {
    setActive(index);
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div
      className="context-menu add-picker-list"
      role="dialog"
      aria-label={name}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) onClose(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // Only the list closes, not the page.
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        }
      }}
    >
      <div className="add-picker-find">
        <SearchIcon size={13} />
        <input
          className="text-input"
          value={query}
          placeholder={find}
          aria-label={find}
          role="combobox"
          aria-expanded="true"
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={found[active] ? `${id}-${active}` : undefined}
          spellCheck={false}
          autoFocus
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            onFind?.(event.target.value.trim());
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (found.length > 0) move((active + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (found[active]) onPick(found[active].key);
            }
          }}
        />
      </div>
      <div className="add-picker-options" id={id} role="listbox" aria-label={listName} ref={list}>
        {found.map((option, index) => (
          <div
            key={option.key}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === active}
            className={`menu-item${index === active ? " open" : ""}`}
            // The box keeps the focus.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => onPick(option.key)}
          >
            {option.icon && <span className="menu-icon">{option.icon}</span>}
            <span className={`menu-label${option.code?.label ? " code" : ""}`} title={option.label}>
              {option.label}
            </span>
            {option.detail && <span className={`menu-detail${option.code?.detail ? " code" : ""}`}>{option.detail}</span>}
          </div>
        ))}
        {found.length === 0 && <div className="add-picker-none">{none(words)}</div>}
      </div>
      {footer && (
        <>
          <div className="menu-separator" />
          {footer(() => onClose(true))}
        </>
      )}
    </div>
  );
}
