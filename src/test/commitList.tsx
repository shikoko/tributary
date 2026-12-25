// The commit list for interface tests, 20 rows tall on screen: happy-dom lays nothing out, so how big things are and how far
// they scroll is worked out here.
import { useRef, type ComponentProps } from "react";
import { vi } from "vitest";
import { CommitList, DEFAULT_COLUMNS } from "../components/CommitList";

export const ROW = 36;
export const ON_SCREEN = 20;

/** What a test says about a list; the rest is as it is for a list nothing else is said about. */
export type Given = Partial<ComponentProps<typeof CommitList>>;

export function List(given: Given & Pick<ComponentProps<typeof CommitList>, "snapshot">) {
  const viewButton = useRef<HTMLButtonElement>(null);
  const nothing = () => {};
  return (
    <CommitList
      selectedId="m1"
      selectedIds={null}
      picks={0}
      onSelect={nothing}
      matchIds={null}
      focusIds={null}
      dense={false}
      columnWidths={{ refs: null, graph: null }}
      onColumnWidths={nothing}
      columnOptions={DEFAULT_COLUMNS}
      daySeparators={false}
      onHeaderContextMenu={nothing}
      viewButton={viewButton}
      onViewMenu={nothing}
      onContextMenu={nothing}
      onShowChecks={nothing}
      onPillActivate={nothing}
      onPillContextMenu={nothing}
      onMorePills={nothing}
      onPillFocus={nothing}
      previews={false}
      loadDetails={() => new Promise(() => {})}
      onDropRef={nothing}
      initialPlace={null}
      onPlaceChange={nothing}
      onLoadMore={nothing}
      loadingMore={false}
      laneLabel={null}
      onLaneHover={nothing}
      {...given}
    />
  );
}

/** Call it before each test (and vi.restoreAllMocks after): a list of 20 rows on screen, 1000px wide, as long as its rows are tall. */
export function layOutLists() {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(ON_SCREEN * ROW);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    return parseFloat(this.querySelector<HTMLElement>(".list-spacer")?.style.height ?? "0");
  });
  // Nor does it stop at the list's ends.
  const tops = new WeakMap<Element, number>();
  const within = (element: Element, top: number) => Math.max(0, Math.min(top, element.scrollHeight - element.clientHeight));
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) {
    return within(this, tops.get(this) ?? 0);
  });
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (this: Element, top: number) {
    tops.set(this, within(this, top));
  });
}
