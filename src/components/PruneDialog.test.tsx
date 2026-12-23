// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PruneInfo } from "../api";
import { makeLookup, PullRequestsContext } from "../lib/pullRequests";
import { later, person, render, screen, waitFor, within } from "../test/interface";
import { candidate, copy, listing, request, unmerged } from "../test/prune";

const api = vi.hoisted(() => ({ pruneCandidates: vi.fn(), mergedCounts: vi.fn(), runAction: vi.fn() }));
vi.mock("../api", async (original) => ({ ...(await original<object>()), ...api }));
const { PruneDialog } = await import("./PruneDialog");

const onDelete = vi.fn();
const onCancel = vi.fn();
const LIST = [
  candidate("docs/shortcuts", { here: copy({ id: "d0" }), gone: true }),
  candidate("feature/capture", { here: copy({ id: "c1" }), there: copy({ id: "c1" }) }),
  candidate("feature/templates", { there: copy({ id: "e2" }) }),
  candidate("feature/offline", { here: copy({ id: "f3" }), there: copy({ id: "f3" }) }),
  candidate("feature/tags", { there: copy({ id: "b4", mine: false, author: "Lena Fischer" }) }),
  candidate("fix/date-picker", { here: unmerged(2, { id: "a5" }), gone: true }),
];

beforeEach(() => {
  localStorage.clear();
  for (const fake of [...Object.values(api), onDelete, onCancel]) fake.mockReset();
  api.runAction.mockResolvedValue({ message: "" });
  api.mergedCounts.mockImplementation(async (_path: string, into: string[]) => into.map((name) => name.length));
});

async function draw(info: PruneInfo = listing(LIST), more: Partial<Parameters<typeof PruneDialog>[0]> = {}) {
  api.pruneCandidates.mockResolvedValue(info);
  render(
    <PullRequestsContext.Provider value={makeLookup([request("feature/offline", 31)], () => {})}>
      <PruneDialog repoPath="/work/notebook" fetchFirst={false} remotes={["origin"]} pinned={[]} protectedNames={["main"]} onCancel={onCancel} onDelete={onDelete} {...more} />
    </PullRequestsContext.Provider>,
  );
  await screen.findByRole("button", { name: /^Merged into|^Choose a branch/ });
}
const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const isTicked = (name: string) => box(name).checked;
const rowNames = () => [...document.querySelectorAll(".prune-name")].map((name) => name.textContent);
const line = (name: string) => screen.getByText(name).closest("tr")!;
const deleteButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Delete/ });
const HERE = "Tick every merged branch here";
const THERE = "Tick every branch that's safe to delete from origin";

describe("the Prune branches window", () => {
  it("ticks the merged branches here when it opens, and nothing on the remote", async () => {
    await draw();
    expect(isTicked("Delete docs/shortcuts here")).toBe(true);
    expect(isTicked("Delete feature/capture here")).toBe(true);
    expect(isTicked("Delete feature/offline here")).toBe(true);
    expect(isTicked("Delete fix/date-picker here")).toBe(false);
    expect(screen.getAllByRole("checkbox", { name: /^Delete .* from origin$/ }).some((each) => (each as HTMLInputElement).checked)).toBe(false);
    expect(deleteButton().textContent).toBe("Delete 3 branches");
  });

  it("has a place for each copy, and says where there's none", async () => {
    await draw();
    expect(within(line("docs/shortcuts")).getByText("gone").title).toBe("docs/shortcuts was already deleted from origin");
    expect(within(line("feature/templates")).getByTitle("You have no local branch feature/templates").textContent).toBe("–");
    expect(screen.queryByRole("checkbox", { name: "Delete feature/templates here" })).toBeNull();
    expect(screen.getAllByRole("columnheader").map((heading) => heading.textContent)).toEqual(["Branch", "Here", "origin"]);
  });

  it("lists those to check first last, with why", async () => {
    await draw();
    expect(rowNames().slice(0, 3)).toEqual(["docs/shortcuts", "feature/capture", "feature/templates"]);
    within(line("feature/offline")).getByText("#31 is still open");
    within(line("feature/tags")).getByText("last commit by Lena Fischer");
    within(line("fix/date-picker")).getByText("2 commits not in main");
  });

  it("ticks all the safe ones in a column from its heading, and unticks them", async () => {
    const you = person();
    await draw();
    expect(box(HERE).indeterminate).toBe(true);
    await you.click(box(THERE));
    expect(["feature/capture", "feature/templates", "feature/offline", "feature/tags"].map((name) => isTicked(`Delete ${name} from origin`))).toEqual([true, true, false, false]);
    expect(box(THERE).indeterminate).toBe(true);
    expect(deleteButton().textContent).toBe("Delete 3 here and 2 from origin");
    await you.click(box(THERE));
    expect(box(THERE).checked || box(THERE).indeterminate).toBe(false);
    await you.click(box(HERE));
    expect(deleteButton().disabled).toBe(true);
    await you.click(box("Delete fix/date-picker here"));
    expect(box(HERE).indeterminate).toBe(true);
    await you.click(box(HERE));
    expect(box(HERE).checked).toBe(true);
    expect(deleteButton().textContent).toBe("Delete 4 branches");
  });

  it("deletes each ticked copy, with what it takes to put it back", async () => {
    const you = person();
    await draw();
    await you.click(box("Delete feature/capture from origin"));
    await you.click(box("Delete feature/offline here"));
    await you.click(deleteButton());
    expect(onDelete).toHaveBeenCalledExactlyOnceWith([
      { name: "docs/shortcuts", id: "d0", remote: "origin", merge: "refs/heads/docs/shortcuts" },
      { name: "feature/capture", id: "c1", remote: "origin", merge: "refs/heads/feature/capture" },
      { name: "feature/capture", id: "c1", onRemote: "origin" },
    ]);
  });

  it("warns about an open pull request, and commits that aren't merged, once they're ticked", async () => {
    const you = person();
    await draw();
    expect(document.querySelector(".dialog-warning")).toBeNull();
    await you.click(box("Delete feature/offline from origin"));
    await you.click(box("Delete fix/date-picker here"));
    const warnings = [...document.querySelectorAll(".dialog-warning")].map((warning) => warning.textContent);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/^fix\/date-picker has commits that aren't in main/);
    expect(warnings[1]).toMatch(/^#31 is still open/);
  });

  it("never lists protected or pinned branches", async () => {
    await draw(listing(LIST), { protectedNames: ["main", "feature/capture"], pinned: ["refs/remotes/origin/feature/templates", "refs/heads/docs/shortcuts"] });
    expect(rowNames()).toEqual(["feature/offline", "feature/tags", "fix/date-picker"]);
    expect(deleteButton().textContent).toBe("Delete 1 branch");
  });

  it("without a remote has only the column for here", async () => {
    await draw(listing([candidate("feature/a", { here: copy() })], { remote: null, shared: false }), { remotes: [] });
    expect(screen.getAllByRole("columnheader").map((heading) => heading.textContent)).toEqual(["Branch", "Here"]);
    screen.getByText(/are never listed\. You can undo this\.$/);
  });
});

describe("choosing what they were merged into", () => {
  const picker = () => screen.getByRole("button", { name: /^Merged into/ });
  const offered = () => within(screen.getByRole("listbox", { name: "Branches" })).getAllByRole("option").map((option) => option.textContent);

  it("starts with the branch it was opened for, or the main one", async () => {
    await draw();
    expect(api.pruneCandidates).toHaveBeenLastCalledWith("/work/notebook", null, null);
    expect(picker().textContent).toBe("main");
    document.body.innerHTML = "";
    await draw(listing(LIST, { into: "develop" }), { into: "develop" });
    expect(api.pruneCandidates).toHaveBeenLastCalledWith("/work/notebook", null, "develop");
  });

  it("finds a branch by typing, says how many are merged into each, and lists those of the one picked", async () => {
    const you = person();
    await draw();
    expect(api.mergedCounts).not.toHaveBeenCalled();
    await you.click(picker());
    expect(api.mergedCounts).toHaveBeenCalledExactlyOnceWith("/work/notebook", ["main", "develop", "feature/export"], ["main"]);
    await screen.findByText("7 merged");
    await you.click(box("Delete feature/capture from origin"));
    await you.click(picker());
    await you.keyboard("EXP");
    expect(offered()).toEqual(["feature/export14 merged"]);
    api.pruneCandidates.mockResolvedValue(listing([candidate("feature/capture", { here: copy(), there: copy() })], { into: "feature/export" }));
    await you.keyboard("{Enter}");
    await waitFor(() => expect(rowNames()).toEqual(["feature/capture"]));
    expect(api.pruneCandidates).toHaveBeenLastCalledWith("/work/notebook", null, "feature/export");
    // What was ticked for main isn't for this one.
    expect(isTicked("Delete feature/capture from origin")).toBe(false);
    expect(isTicked("Delete feature/capture here")).toBe(true);
    // Counted once each.
    expect(api.mergedCounts).toHaveBeenCalledOnce();
  });

  it("says when no branch has that name, and does nothing for the one chosen already", async () => {
    const you = person();
    await draw();
    await you.click(picker());
    await you.keyboard("zzz");
    screen.getByText("No branch has “zzz” in its name");
    await you.clear(screen.getByRole("combobox", { name: "Find a branch" }));
    await you.keyboard("{Enter}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(picker());
    expect(api.pruneCandidates).toHaveBeenCalledOnce();
  });

  it("closes only the list with Escape", async () => {
    const you = person();
    await draw();
    await you.click(picker());
    await you.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("deletes nothing while the other branch's list is read, and keeps the old one if that fails", async () => {
    const you = person();
    await draw();
    const reading = later<PruneInfo>();
    api.pruneCandidates.mockReturnValue(reading.promise);
    await you.click(picker());
    await you.click(screen.getByRole("option", { name: /develop/ }));
    expect(picker().textContent).toBe("develop");
    expect(deleteButton().disabled).toBe(true);
    reading.reject("There is no branch develop.");
    await screen.findByText("There is no branch develop.");
    expect(picker().textContent).toBe("main");
    expect(rowNames()).toHaveLength(6);
    expect(deleteButton().disabled).toBe(false);
  });

  it("asks for one when there's no usual main branch", async () => {
    await draw(listing([], { into: null, shared: false }));
    screen.getByRole("button", { name: "Choose a branch" });
    screen.getByText("Choose a branch to see what's been merged into it.");
  });

  it("says when the remote doesn't have the branch, so nothing there can be ticked at once", async () => {
    const both = candidate("feature/a", { here: copy(), there: unmerged(0) });
    await draw(listing([both], { into: "try/spike", shared: false }));
    screen.getByText("try/spike isn't on origin, so Tributary can't tell which branches there are safe to delete.");
    expect(box(THERE).disabled).toBe(true);
    expect(box("Delete feature/a from origin").disabled).toBe(false);
  });
});

describe("reading the list", () => {
  const months = () => screen.getByRole<HTMLSelectElement>("combobox", { name: /Also old branches/ });

  it("fetches first, and says when the remote couldn't be reached", async () => {
    api.runAction.mockRejectedValue("no network");
    await draw(listing(LIST), { fetchFirst: true });
    expect(api.runAction).toHaveBeenCalledExactlyOnceWith("/work/notebook", { kind: "fetch", background: true });
    screen.getByText("Couldn't reach the remote, so this is as of the last fetch.");
  });

  it("keeps the ticks when old branches are asked for, which are listed unticked", async () => {
    const you = person();
    await draw();
    await you.click(box("Delete feature/capture here"));
    await you.click(box("Delete feature/capture from origin"));
    const old = candidate("spike/lantern", { here: unmerged(1, { idle: true, time: Math.floor(Date.now() / 1000) - 400 * 86_400 }) });
    api.pruneCandidates.mockResolvedValue(listing([...LIST, old]));
    await you.selectOptions(months(), "6");
    await screen.findByText("spike/lantern");
    expect(api.pruneCandidates).toHaveBeenLastCalledWith("/work/notebook", 183, "main");
    within(line("spike/lantern")).getByText("no commits for over a year");
    expect(isTicked("Delete spike/lantern here")).toBe(false);
    expect(isTicked("Delete feature/capture here")).toBe(false);
    expect(isTicked("Delete feature/capture from origin")).toBe(true);
    expect(isTicked("Delete docs/shortcuts here")).toBe(true);
    expect(JSON.parse(localStorage.getItem("tributary.prune.idleMonths")!)).toBe(6);
  });

  it("ignores an earlier reading that finishes late", async () => {
    const you = person();
    await draw();
    const [slow, quick] = [later<PruneInfo>(), later<PruneInfo>()];
    api.pruneCandidates.mockReturnValueOnce(slow.promise).mockReturnValueOnce(quick.promise);
    await you.selectOptions(months(), "3");
    await you.selectOptions(months(), "12");
    quick.resolve(listing(LIST.slice(0, 1)));
    await waitFor(() => expect(rowNames()).toEqual(["docs/shortcuts"]));
    slow.resolve(listing(LIST));
    await Promise.resolve();
    expect(rowNames()).toEqual(["docs/shortcuts"]);
  });

  it("says when there's nothing to prune", async () => {
    const you = person();
    await draw(listing([]));
    screen.getByText("Nothing to prune: no other branch is merged into main, and none was deleted from the remote.");
    expect(deleteButton().disabled).toBe(true);
    await you.selectOptions(months(), "3");
    await screen.findByText(/has gone that long without commits\.$/);
  });

  it("shows why it couldn't be read", async () => {
    api.pruneCandidates.mockRejectedValue("This repository has no working tree, so this can't be done here.");
    render(<PruneDialog repoPath="/work/notebook" fetchFirst={false} remotes={[]} pinned={[]} protectedNames={[]} onCancel={onCancel} onDelete={onDelete} />);
    await screen.findByText(/no working tree/);
    expect(deleteButton().disabled).toBe(true);
  });
});
