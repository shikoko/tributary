// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { CommitRow } from "../../api";
import type { BisectMark } from "../../lib/bisect";
import { BisectMarksContext } from "../../lib/bisect";
import { commitRow, person, render } from "../../test/interface";
import { DEFAULT_COLUMNS, GRAPH_PADDING, rowHeightFor, type ColumnOptions, type LabelPlace, type VisibleColumns } from "./layout";
import { ListRow, type RowHandlers } from "./ListRow";

const refs = [
  { name: "main", kind: "branch", current: true },
  { name: "v0.3.0", kind: "tag", current: false },
] as CommitRow["refs"];
const commit = (more: Partial<CommitRow> = {}): CommitRow => ({ ...commitRow("Prepare the 0.3 release notes"), graph: { column: 0, lines: [] }, parents: ["p"], refs, ...more }) as CommitRow;

const handlers = () =>
  Object.fromEntries(
    ["onSelect", "onContextMenu", "onPillActivate", "onPillContextMenu", "onPillFocus", "onMorePills", "onHover", "onLaneHover", "onLeave", "onShowChecks"].map((name) => [name, vi.fn()]),
  ) as unknown as RowHandlers;

/** One row of the list, with the labels in `labels` and the columns that go with it. */
function row(labels: LabelPlace, more: { commit?: CommitRow; options?: Partial<ColumnOptions>; changes?: Parameters<typeof ListRow>[0]["changes"]; on?: RowHandlers } = {}) {
  const options = { ...DEFAULT_COLUMNS, labels, ...more.options };
  const apart = labels !== "under";
  const visible: VisibleColumns = { author: apart && options.author, date: apart && options.date, sha: options.sha };
  const height = rowHeightFor(options, false);
  return (
    <ListRow
      commit={more.commit ?? commit()}
      top={0}
      height={height}
      metrics={{ rowHeight: height, laneWidth: 28, padding: GRAPH_PADDING }}
      lanes={["#48f"]}
      visible={visible}
      options={options}
      ciDots="beside"
      changes={more.changes}
      narrow={false}
      dense={false}
      selected={false}
      primary={false}
      authorNode
      head={false}
      dimmed={false}
      lit={false}
      arrival={0}
      handlers={{ current: more.on ?? handlers() }}
    />
  );
}

const classes = (element: Element | null) => [...(element?.children ?? [])].map((child) => child.className);

describe("a commit's row", () => {
  it("has the labels in a column of their own, joined to the commit by a line", () => {
    const { container } = render(row("column"));
    expect(container.querySelector(".refs-cell")?.textContent).toBe("main+1");
    expect(container.querySelector(".ref-connector")).not.toBeNull();
    expect(classes(container.querySelector(".description"))).toEqual(["summary"]);
    expect(container.querySelector(".cell.author")?.textContent).toBe("Maya Chen");
    expect(container.querySelector(".cell.date")).not.toBeNull();
    expect(container.querySelector(".second-line")).toBeNull();
  });

  it("has them before the message, on the same line", () => {
    const { container } = render(row("message"));
    expect(container.querySelector(".refs-cell")).toBeNull();
    expect(container.querySelector(".ref-connector")).not.toBeNull();
    expect(classes(container.querySelector(".description"))).toEqual(["ref-pills message-labels", "summary"]);
    expect(container.querySelector(".cell.author")?.textContent).toBe("Maya Chen");
    expect(container.querySelector(".second-line")).toBeNull();
  });

  it("has its picture where its lane is as the graph scrolls sideways, and the line to its label no further than the column's edges", () => {
    // The third lane's middle is 80px into the graph.
    const inLane = commit({ graph: { column: 2, lines: [] } });
    const column = render(row("column", { commit: inLane })).container;
    expect(column.querySelector<HTMLElement>(".graph-node")!.style.left).toBe("calc(80px - var(--graph-left, 0px))");
    expect(column.querySelector<HTMLElement>(".ref-connector")!.style.width).toContain("clamp(0px, 80px - var(--graph-left, 0px), var(--graph-width))");
    const message = render(row("message", { commit: inLane })).container;
    expect(message.querySelector<HTMLElement>(".ref-connector")!.style.width).toContain("var(--graph-width) - clamp(0px, 80px - var(--graph-left, 0px), var(--graph-width))");
  });

  it("has them under the message, with the author and the date after them", () => {
    const { container } = render(row("under"));
    expect(classes(container.querySelector(".description"))).toEqual(["first-line", "second-line"]);
    expect(container.querySelector(".first-line")?.textContent).toBe("Prepare the 0.3 release notes");
    expect(classes(container.querySelector(".second-line"))).toEqual(["ref-pills under-labels", "second-line-text"]);
    expect(container.querySelector(".under-labels")?.textContent).toBe("mainv0.3.0");
    expect(container.querySelector(".second-line-author")?.textContent).toBe("Maya Chen");
    expect(container.querySelector(".second-line-date")?.textContent).not.toBe("");
    // No columns for them, and no line across the graph to a label.
    for (const gone of [".refs-cell", ".ref-connector", ".cell.author", ".cell.date"]) expect(container.querySelector(gone)).toBeNull();
    // Commit ids keep their column.
    expect(container.querySelector(".cell.sha")?.textContent).toBe("e261439");
  });

  it("starts the second line of a commit without labels with its author", () => {
    const { container } = render(row("under", { commit: commit({ refs: [] }) }));
    expect(classes(container.querySelector(".second-line"))).toEqual(["second-line-text"]);
  });

  it("leaves out the author or the date when they're turned off", () => {
    const line = (options: Partial<ColumnOptions>) => render(row("under", { options })).container.querySelector(".second-line");
    expect(line({ author: false })?.querySelector(".second-line-author, .second-line-dot")).toBeNull();
    expect(line({ date: false })?.querySelector(".second-line-date, .second-line-dot")).toBeNull();
    expect(classes(line({ author: false, date: false }))).toEqual(["ref-pills under-labels"]);
  });

  it("shows exact dates there too", () => {
    const { container } = render(row("under", { options: { dateFormat: "exact" } }));
    expect(container.querySelector(".second-line-date")?.textContent).toMatch(/19(69|70)/);
  });

  it("keeps what's said about a commit beside its message", () => {
    const marks = new Map<string, BisectMark>([[commit().id, "good"]]);
    const { container } = render(<BisectMarksContext.Provider value={marks}>{row("under")}</BisectMarksContext.Provider>);
    expect(classes(container.querySelector(".first-line"))).toEqual(["bisect-tag good", "summary"]);
  });

  it("puts the uncommitted changes' counts on their second line", () => {
    const worktree = commit({ id: "worktree", kind: "worktree", refs: [], parents: [] });
    const changes = { added: 2, modified: 1, deleted: 0, conflicted: 0 };
    const under = render(row("under", { commit: worktree, changes })).container;
    expect(under.querySelector(".first-line")?.textContent).toBe("Uncommitted changes");
    expect(under.querySelector(".second-line")?.textContent).toBe("+2~1");
    const column = render(row("column", { commit: worktree, changes })).container;
    expect(classes(column.querySelector(".description"))).toEqual(["summary wip", "change-counts"]);
  });

  it("checks out and opens menus from a label under the message, as from the others", async () => {
    const on = handlers();
    const { container } = render(row("under", { on }));
    const label = container.querySelector(".under-labels .ref-pill")!;
    const user = person();
    await user.dblClick(label);
    expect(on.onPillActivate).toHaveBeenCalledWith(expect.objectContaining({ name: "main" }), expect.anything());
    await user.pointer({ keys: "[MouseRight]", target: label });
    expect(on.onPillContextMenu).toHaveBeenCalledWith(expect.objectContaining({ name: "main" }), expect.anything(), expect.any(Number), expect.any(Number));
    await user.hover(label);
    expect(on.onLaneHover).toHaveBeenCalled();
  });
});
