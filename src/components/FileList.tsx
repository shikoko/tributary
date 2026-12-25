import { Fragment, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FileSizesShown } from "../lib/fileSizes";
import { FileSortButton } from "./FileSortButton";
import { CloseIcon, SearchIcon } from "./Icons";
import { Button } from "./ui/Button";
import { locale, t } from "../i18n";

/** Every row is this tall (see .file)… */
const ROW = 26;
/** …but a file's with its size below its name (see .file.sized). */
const SIZED_ROW = 42;
/** Rows drawn beyond the visible ones, so scrolling doesn't show gaps. */
const OVERSCAN = 30;
/** Shorter lists are drawn whole. */
const DRAW_ALL_UP_TO = 300;

interface Props<T> {
  items: T[];
  keyOf: (item: T) => string;
  render: (item: T) => ReactNode;
  /** The item is a folder of the tree, one line high, not a file. */
  isFolder?: (item: T) => boolean;
}

/** Where each row starts, from the top of the list, and at the end, how high the list is. */
export function rowTops<T>(items: T[], isTall: (item: T) => boolean): number[] {
  const tops = [0];
  for (const item of items) tops.push(tops[tops.length - 1] + (isTall(item) ? SIZED_ROW : ROW));
  return tops;
}

/** The row at height `y` in the list: the last one starting there or above. */
export function rowAt(tops: number[], y: number): number {
  let low = 0;
  let high = tops.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (tops[middle] <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * A list of files of any length: a long one draws only the rows on screen (and some either
 * side) as the panel scrolls, so a commit with tens of thousands of files stays quick.
 */
export function FileList<T>({ items, keyOf, render, isFolder }: Props<T>) {
  const list = useRef<HTMLUListElement>(null);
  const [range, setRange] = useState({ start: 0, end: Math.min(items.length, 100) });
  const virtual = items.length > DRAW_ALL_UP_TO;
  const sized = useContext(FileSizesShown) !== null;
  const tops = virtual ? rowTops(items, (item) => sized && !isFolder?.(item)) : [0];
  const height = tops[tops.length - 1];
  const latest = useRef(tops);
  latest.current = tops;

  useLayoutEffect(() => {
    const element = list.current;
    if (!virtual || !element) return;
    const scroller = element.closest<HTMLElement>(".details-scroll") ?? document.scrollingElement;
    if (!scroller) return;
    const update = () => {
      // Where the visible part of the panel falls in the list.
      const offset = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const from = -offset;
      const start = Math.max(0, rowAt(latest.current, from) - OVERSCAN);
      const end = Math.min(items.length, rowAt(latest.current, from + scroller.clientHeight) + 1 + OVERSCAN);
      setRange((current) => (current.start === start && current.end === end ? current : { start, end: Math.max(start, end) }));
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [virtual, items.length, height]);

  if (!virtual) {
    return <ul className="file-list">{items.map((item) => <Fragment key={keyOf(item)}>{render(item)}</Fragment>)}</ul>;
  }
  // Until the list is measured again, one that got shorter has fewer rows than were drawn.
  const start = Math.min(range.start, items.length);
  const end = Math.min(range.end, items.length);
  return (
    <ul ref={list} className="file-list">
      {start > 0 && <li className="file-spacer" aria-hidden style={{ height: tops[start] }} />}
      {items.slice(start, end).map((item) => (
        <Fragment key={keyOf(item)}>{render(item)}</Fragment>
      ))}
      {end < items.length && <li className="file-spacer" aria-hidden style={{ height: height - tops[end] }} />}
    </ul>
  );
}

interface FilterProps {
  value: string;
  onChange: (value: string) => void;
  /** How many files match, and how many there are. */
  shown: number;
  total: number;
  /** The files say when they last changed, so they can be sorted by it. */
  times?: boolean;
}

/** A field to narrow a long file list down by name or folder, and the order it's in. */
export function FileFilter({ value, onChange, shown, total, times }: FilterProps) {
  return (
    <div className="file-filter">
      <SearchIcon size={13} />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value) {
            event.stopPropagation();
            onChange("");
          }
        }}
        placeholder={t("fileList.filterFiles", { files: t("count.file", { count: total }) })}
        spellCheck={false}
        aria-label={t("fileList.filterFilesByNameOrFolder")}
      />
      {value && (
        <>
          <span className="file-filter-count">
            {t("fileList.shownOfTotal", { shown: shown.toLocaleString(locale()), total: total.toLocaleString(locale()) })}
          </span>
          <Button kind="icon" size="small" onClick={() => onChange("")} aria-label={t("fileList.clearTheFilter")} title={t("fileList.clearEsc")}>
            <CloseIcon size={12} />
          </Button>
        </>
      )}
      <FileSortButton times={times} />
    </div>
  );
}
