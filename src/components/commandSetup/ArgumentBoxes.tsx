// A custom command's arguments as boxes to type in, drag into order, and put values in from a menu.
import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { OFFERED, dropIndex, insertValue, moveArgument, token } from "../../lib/commandSetup";
import { fillParts, valueParts, type CommandValues, type Placeholder } from "../../lib/customCommands";
import { BracesIcon, CloseIcon, GripIcon, PlusIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";
import { Filled, MISSING, VALUE_TEXT, previewValues } from "./ValueBox";

/** A row being dragged: from where, to where it would land, how far it's moved, and the rows' places when it started. */
interface Dragging {
  from: number;
  to: number;
  moved: number;
  /** Each row's middle and height, when the drag started. */
  rows: { middle: number; height: number }[];
  startY: number;
}

/**
 * A program's arguments, each in a box of its own: changed there, moved by its handle (dragged,
 * or with the arrow keys), a value put in from its { } menu, taken out with ×, or one added at
 * the end. A box with values in it says what it fills in as on the open repository.
 */
export function ArgumentBoxes({ args, onArgs, sample }: { args: string[]; onArgs: (args: string[]) => void; sample: CommandValues | null }) {
  // One added and not typed in yet: a box of its own, not an argument until something's in it.
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<number | null>(null);
  const [drag, setDrag] = useState<Dragging | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const shownText = useRef<(HTMLSpanElement | null)[]>([]);
  const grips = useRef<(HTMLButtonElement | null)[]>([]);
  const addButton = useRef<HTMLButtonElement>(null);
  // Where the cursor was in each box, to put a value there from its menu.
  const carets = useRef(new Map<number, [number, number]>());
  const focusNext = useRef<{ index: number; on: "box" | "grip" | "add"; select?: [number, number] } | null>(null);
  const valueLabel = t("customCommandDialog.value");
  const values = previewValues(sample);
  const rows = adding ? [...args, ""] : args;

  useLayoutEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    if (want.on === "add") return addButton.current?.focus();
    const element = want.on === "box" ? boxes.current[want.index] : grips.current[want.index];
    element?.focus();
    if (want.select && element instanceof HTMLInputElement) element.setSelectionRange(want.select[0], want.select[1]);
  });

  const set = (index: number, text: string) => {
    if (index === args.length) {
      if (text === "") return;
      setAdding(false);
      onArgs([...args, text]);
      return;
    }
    onArgs(args.map((arg, at) => (at === index ? text : arg)));
  };
  const remove = (index: number, focus: boolean) => {
    carets.current.clear();
    // One added and not typed in yet goes too, as it does when the focus leaves it.
    setAdding(false);
    if (index < args.length) onArgs(args.filter((_, at) => at !== index));
    const left = index < args.length ? args.length - 1 : args.length;
    if (focus) focusNext.current = left > 0 ? { index: Math.min(index, left - 1), on: "box" } : { index: 0, on: "add" };
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= args.length || from >= args.length) return;
    carets.current.clear();
    onArgs(moveArgument(args, from, to));
    focusNext.current = { index: to, on: "grip" };
  };
  const put = (index: number, name: Placeholder | "ask") => {
    const text = rows[index] ?? "";
    const [start, end] = carets.current.get(index) ?? [text.length, text.length];
    const next = insertValue(text, start, end, token(name, valueLabel), false);
    setMenu(null);
    set(index, next.value);
    focusNext.current = { index, on: "box", select: next.select };
  };
  const add = () => {
    setAdding(true);
    focusNext.current = { index: args.length, on: "box" };
  };
  // The values shown under the box, picked out, scroll with what's typed.
  const follow = (index: number) => {
    const box = boxes.current[index];
    const shown = shownText.current[index];
    if (box && shown) shown.scrollLeft = box.scrollLeft;
    if (box) carets.current.set(index, [box.selectionStart ?? box.value.length, box.selectionEnd ?? box.value.length]);
  };

  const startDrag = (event: PointerEvent<HTMLButtonElement>, index: number) => {
    if (event.button !== 0 || index >= args.length || !list.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const items = [...list.current.querySelectorAll<HTMLElement>(":scope > .setup-arg-row")];
    const gap = items.length > 1 ? items[1].getBoundingClientRect().top - items[0].getBoundingClientRect().bottom : 0;
    setDrag({
      from: index,
      to: index,
      moved: 0,
      startY: event.clientY,
      rows: items.map((item) => {
        const box = item.getBoundingClientRect();
        return { middle: box.top + box.height / 2, height: box.height + gap };
      }),
    });
  };
  /** Where the dragged one would land with the pointer at `y`. */
  const landing = (drag: Dragging, y: number): number =>
    dropIndex(
      drag.rows.slice(0, args.length).map((row) => row.middle),
      drag.from,
      drag.rows[drag.from].middle + y - drag.startY,
    );
  const dragTo = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    setDrag({ ...drag, moved: event.clientY - drag.startY, to: landing(drag, event.clientY) });
  };
  // Where the pointer is let go, not where the last move drawn had it: a quick one can be ahead of it.
  const drop = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    setDrag(null);
    const to = landing(drag, event.clientY);
    if (to !== drag.from) move(drag.from, to);
  };
  // How far each row is moved while one is dragged: the dragged one with the pointer, the ones it passed out of its way.
  const offset = (index: number): number => {
    if (!drag) return 0;
    if (index === drag.from) return drag.moved;
    const height = drag.rows[drag.from].height;
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -height;
    if (drag.to < drag.from && index >= drag.to && index < drag.from) return height;
    return 0;
  };

  return (
    <>
      {rows.length > 0 && (
        <ol className={`setup-arg-boxes${drag ? " dragging" : ""}`} ref={list} aria-label={t("commandSetup.arguments")}>
          {rows.map((arg, index) => {
            const number = String(index + 1);
            const parts = valueParts(arg);
            // What it fills in as here, when a value here is filled in.
            const filled = sample && parts.some((part) => part.value) ? fillParts(arg, values, MISSING) : null;
            const fills = filled?.some((part) => part.kind === "value") ? filled : null;
            const moved = offset(index);
            return (
              <li
                key={index}
                className={`setup-arg-row${drag?.from === index ? " lifted" : ""}`}
                style={moved ? { transform: `translateY(${moved}px)` } : undefined}
              >
                <button
                  type="button"
                  className="setup-arg-grip"
                  ref={(element) => {
                    grips.current[index] = element;
                  }}
                  aria-label={t("commandSetup.moveArgumentNumber", { number })}
                  title={t("commandSetup.dragItOrUseTheArrowKeys")}
                  disabled={index >= args.length || args.length < 2}
                  // Pressing a button in a box's row (its handle, { } or ×) leaves the focus in
                  // the box, as a Mac does anyway (a click doesn't focus a button there): an
                  // empty box goes when the focus leaves its row.
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerDown={(event) => startDrag(event, index)}
                  onPointerMove={dragTo}
                  onPointerUp={drop}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(event) => {
                    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                    if (!step) return;
                    event.preventDefault();
                    move(index, index + step);
                  }}
                >
                  <GripIcon size={13} />
                </button>
                <span className="setup-arg-number" aria-hidden="true">
                  {number}
                </span>
                <span className="setup-arg-field">
                  <span
                    className="setup-arg-shown"
                    aria-hidden="true"
                    ref={(element) => {
                      shownText.current[index] = element;
                    }}
                  >
                    {parts.map((part, at) => (
                      <span key={at} className={part.value ? "setup-arg-value" : undefined}>
                        {part.text}
                      </span>
                    ))}
                  </span>
                  <input
                    className="text-input setup-arg-box"
                    ref={(element) => {
                      boxes.current[index] = element;
                    }}
                    value={arg}
                    aria-label={t("commandSetup.argumentNumber", { number })}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    onChange={(event) => set(index, event.target.value)}
                    onInput={() => follow(index)}
                    onScroll={() => follow(index)}
                    onSelect={() => follow(index)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        // The next one, or a new one after the last.
                        event.preventDefault();
                        if (index < args.length - 1) focusNext.current = { index: index + 1, on: "box" };
                        else if (arg !== "") add();
                        setMenu(null);
                      }
                    }}
                    onBlur={(event) => {
                      follow(index);
                      // An empty one goes, unless it's its own menu that's being used.
                      const row = event.currentTarget.closest(".setup-arg-row");
                      if (arg === "" && !(event.relatedTarget instanceof Node && row?.contains(event.relatedTarget))) remove(index, false);
                    }}
                  />
                </span>
                <ValueMenu
                  open={menu === index}
                  label={t("commandSetup.putAValueInArgumentNumber", { number })}
                  onOpen={(open) => setMenu(open ? index : null)}
                  onPick={(name) => put(index, name)}
                />
                <button
                  type="button"
                  className="setup-arg-remove"
                  aria-label={t("commandSetup.takeOutArgumentNumber", { number })}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => remove(index, true)}
                >
                  <CloseIcon size={12} />
                </button>
                {fills && (
                  <span className="setup-arg-fills">
                    {tx("commandSetup.fillsInAsValue", {
                      value: (
                        <code>
                          <Filled parts={fills} />
                        </code>
                      ),
                    })}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {!adding && (
        <Button kind="link" className="setup-arg-add" ref={addButton} onClick={add}>
          <PlusIcon size={12} />
          {t("commandSetup.addAnArgument")}
        </Button>
      )}
    </>
  );
}

/** An argument's { } button, and the values it puts in. */
function ValueMenu({
  open,
  label,
  onOpen,
  onPick,
}: {
  open: boolean;
  label: string;
  onOpen: (open: boolean) => void;
  onPick: (name: Placeholder | "ask") => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  // Above the button when there isn't room for it below, in what scrolls.
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    if (!open) return setUp(false);
    const element = menu.current;
    const room = element?.closest(".settings-panel")?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    const box = element?.getBoundingClientRect();
    if (box && box.bottom > room.bottom && box.top - box.height - 40 > room.top) setUp(true);
    items.current[0]?.focus();
  }, [open]);
  const close = () => {
    onOpen(false);
    button.current?.focus();
  };
  return (
    <span
      className="setup-arg-put"
      onBlur={(event) => {
        if (open && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) onOpen(false);
      }}
    >
      <button
        type="button"
        ref={button}
        className={`setup-arg-put-button${open ? " open" : ""}`}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        // The focus stays in the argument's box until the menu takes it (see ArgumentBoxes),
        // and comes back here when this closes the menu, from its first item.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (open ? close() : onOpen(true))}
      >
        <BracesIcon size={13} />
      </button>
      {open && (
        <div
          className={`context-menu setup-arg-menu${up ? " up" : ""}`}
          ref={menu}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={(event) => {
            const at = items.current.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : OFFERED.length - 1;
              items.current[(at + step) % OFFERED.length]?.focus();
            } else if (event.key === "Escape") {
              // Only the menu closes, not the page.
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "Tab") onOpen(false);
          }}
        >
          {OFFERED.map((name, index) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              className="menu-item"
              tabIndex={-1}
              ref={(element) => {
                items.current[index] = element;
              }}
              // The box keeps its cursor's place.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(name)}
            >
              <span className="menu-label">{VALUE_TEXT[name].label()}</span>
              {name !== "ask" && <code className="menu-detail">{`{${name}}`}</code>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
