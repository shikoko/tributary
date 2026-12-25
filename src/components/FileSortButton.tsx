import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FILE_ORDERS, sortFor, useFileSort, type FileOrder, type FileSort } from "../lib/fileSort";
import { FILTER_FROM } from "../lib/fileFilter";
import { ContextMenu, type MenuAnchor, type MenuItem } from "./ContextMenu";
import { useFilesLayout } from "./FilesLayoutSwitch";
import { SortDownIcon, SortUpIcon } from "./Icons";
import { Icon } from "./iconSet/Icon";
import { t } from "../i18n";

const NAMES: Record<FileOrder, string> = {
  path: t("fileSort.path"),
  name: t("common.name"),
  size: t("common.size"),
  type: t("fileSort.type"),
  status: t("fileSort.status"),
  time: t("fileSort.lastChanged"),
};

const LETTERS = [t("fileSort.aToZ"), t("fileSort.zToA")];
/** Each order's two ways round, the one it starts with first. Statuses have an order of their own. */
const WAYS: Record<FileOrder, string[]> = {
  path: LETTERS,
  name: LETTERS,
  size: [t("fileSort.largestFirst"), t("fileSort.smallestFirst")],
  type: LETTERS,
  status: [],
  time: [t("fileSort.newestFirst"), t("fileSort.oldestFirst")],
};

/** An order in words, for a list of settings: "Size", or "Size · Smallest first". */
export const sortInWords = ({ by, reversed }: FileSort) => (reversed && WAYS[by].length > 0 ? `${NAMES[by]} · ${WAYS[by][1]}` : NAMES[by]);

/** An empty icon, so an order without the tick is as high as the one with it. */
const NO_ICON = <Icon />;

/**
 * The order the files are in, at the end of the filter box, with a menu to change it: one
 * choice, remembered, for every long list of files. `times`: these files say when they last
 * changed.
 */
export function FileSortButton({ times = false }: { times?: boolean }) {
  const [chosen, setSort] = useFileSort();
  const [layout] = useFilesLayout();
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const sort = sortFor(chosen, FILTER_FROM + 1, times);
  // In a tree, files are under their folders already: by path is by name.
  const tree = layout === "tree";
  const by = tree && sort.by === "path" ? "name" : sort.by;
  const orders = FILE_ORDERS.filter((order) => (order !== "path" || !tree) && (order !== "time" || times));
  const items: MenuItem[] = [
    ...orders.map((order) => ({ label: NAMES[order], icon: NO_ICON, checked: by === order, onSelect: () => order !== by && setSort({ by: order, reversed: false }) })),
    ...WAYS[by].map((label, index) => ({ label, icon: NO_ICON, checked: sort.reversed === (index === 1), separated: index === 0, onSelect: () => setSort({ by: sort.by, reversed: index === 1 }) })),
  ];
  const Arrow = sort.reversed ? SortUpIcon : SortDownIcon;
  const says = t("fileSort.sortTheFilesOrder", { order: NAMES[by] });
  return (
    <>
      <button
        ref={button}
        className={`file-sort${sort.by === "path" && !sort.reversed ? "" : " chosen"}`}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={says}
        title={says}
        onClick={() => setAnchor(button.current && { element: button.current, align: "right" })}
      >
        <Arrow size={13} />
        <span className="button-label">{NAMES[by]}</span>
      </button>
      {/* On the page itself: WebKit places what's fixed inside a size container by the container. */}
      {anchor &&
        createPortal(
          <ContextMenu
            x={0}
            y={0}
            anchor={anchor}
            items={items}
            onClose={() => {
              setAnchor(null);
              button.current?.focus();
            }}
          />,
          document.body,
        )}
    </>
  );
}
