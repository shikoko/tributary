// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { conflictCommits, fileDiff, type Action, type FileDiff, type Media, type WholeBecause } from "../../api";
import { later, person, render, screen, waitFor, within } from "../../test/interface";
import { WholeConflict } from "./WholeConflict";

vi.mock("../../api", async (original) => ({ ...(await original<typeof import("../../api")>()), fileDiff: vi.fn(), conflictCommits: vi.fn() }));
const diff = vi.mocked(fileDiff);
const commits = vi.mocked(conflictCommits);

const PIXEL = "data:image/png;base64,iVBORw0KGgo=";
const picture = (more: Partial<Media> = {}): Media => ({
  kind: "image",
  format: "png",
  before: `${PIXEL}#mine`,
  after: `${PIXEL}#theirs`,
  beforeDimensions: [96, 96],
  afterDimensions: [128, 64],
  beforeNote: null,
  afterNote: null,
  ...more,
});
const changes = (more: Partial<FileDiff> = {}): FileDiff => ({
  path: "assets/coin.png",
  binary: true,
  lfs: false,
  tooLarge: false,
  additions: 0,
  deletions: 0,
  hunks: [],
  sizeBefore: 2000,
  sizeAfter: 3000,
  media: picture(),
  submodule: null,
  ...more,
});

beforeEach(() => {
  localStorage.clear();
  diff.mockReset().mockResolvedValue(changes());
  commits.mockReset().mockResolvedValue({
    mine: { id: "a1", summary: "Make the coin silver", author: "Maya Chen", time: Date.now() / 1000 - 7200 },
    theirs: { id: "b2", summary: "Polish the coin", author: "Priya Nair", time: Date.now() / 1000 - 3600 },
    conflicts: [],
  });
});

function show({ because = "notText" as WholeBecause, run = (() => {}) as (action: Action) => void | Promise<unknown> } = {}) {
  const ran: Action[] = [];
  render(
    <section className="diff-view">
      <WholeConflict repoPath="/work/notebook" path="assets/coin.png" because={because} mine="main" theirs="feature/sync" version={0} run={(action) => (ran.push(action), run(action))} />
    </section>,
  );
  const side = (name: "mine" | "theirs") => within(document.querySelector<HTMLElement>(`.conflict-whole-side.${name}`)!);
  return { ran, side, user: person() };
}
const heading = () => screen.getByRole("heading").textContent;
const modes = () => within(screen.getByRole("group", { name: "Compare the pictures" }));

describe("a picture both sides changed", () => {
  it("shows both versions, each with who changed it", async () => {
    const { side } = show();
    expect(((await screen.findByAltText("assets/coin.png, Mine")) as HTMLImageElement).src).toContain("#mine");
    expect(diff).toHaveBeenCalledWith("/work/notebook", { kind: "conflict", from: "mine", to: "theirs" }, "assets/coin.png");
    expect(heading()).toBe("Both sides changed this picture");
    expect((side("theirs").getByAltText("assets/coin.png, Theirs") as HTMLImageElement).src).toContain("#theirs");
    expect(await side("mine").findByText("Make the coin silver · Maya Chen, 2 hours ago")).toBeTruthy();
    expect(await side("theirs").findByText("Polish the coin · Priya Nair, 1 hour ago")).toBeTruthy();
    expect(side("mine").getByText(/^96 × 96.* · 2 KB$/)).toBeTruthy();
    expect(side("theirs").getByText(/^128 × 64.* · 3 KB$/)).toBeTruthy();
    // They're two to choose between, not one after the other.
    expect(document.body.textContent).not.toMatch(/Before|After|→/);
  });

  it("takes one with its button", async () => {
    const { ran, side, user } = show();
    await screen.findByAltText("assets/coin.png, Mine");
    await user.click(side("theirs").getByRole("button", { name: "Use theirs" }));
    expect(ran).toEqual([{ kind: "resolveConflicts", paths: ["assets/coin.png"], keep: "theirs" }]);
  });

  it("takes one with its key, once", async () => {
    const done = later<void>();
    const { ran, user } = show({ run: () => done.promise });
    await screen.findByAltText("assets/coin.png, Mine");
    await user.keyboard("1");
    await user.keyboard("2");
    expect(ran).toEqual([{ kind: "resolveConflicts", paths: ["assets/coin.png"], keep: "mine" }]);
    expect((screen.getByRole("button", { name: "Use theirs" }) as HTMLButtonElement).disabled).toBe(true);
    done.resolve();
    await waitFor(() => expect((screen.getByRole("button", { name: "Use theirs" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("wipes from mine to theirs, with both still there to take", async () => {
    const { side, user } = show();
    await screen.findByAltText("assets/coin.png, Mine");
    expect(modes().getAllByRole("button").map((button) => button.textContent)).toEqual(["Side by side", "Swipe", "Changed pixels"]);
    await user.click(modes().getByRole("button", { name: "Swipe" }));
    const slider = screen.getByRole("slider", { name: "How much of theirs shows" });
    expect(slider.closest("label")!.textContent).toBe("MineTheirs");
    expect(side("mine").getByRole("button", { name: "Use mine" })).toBeTruthy();
    expect(side("theirs").getByText(/^128 × 64.* · 3 KB$/)).toBeTruthy();
  });

  it("starts side by side when pictures were last compared a way it doesn't have", async () => {
    localStorage.setItem("tributary.diff.imageMode", JSON.stringify("onion"));
    show();
    await screen.findByAltText("assets/coin.png, Mine");
    expect(modes().getByRole("button", { name: "Side by side" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says when a version is too big to show, with nothing to compare", async () => {
    diff.mockResolvedValue(changes({ media: picture({ after: null }), sizeAfter: 90_000_000 }));
    show();
    expect(await screen.findByText("Too big to show here (90 MB)")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Compare the pictures" })).toBeNull();
  });
});

describe("other files taken whole", () => {
  it("names a sound for what it is", async () => {
    diff.mockResolvedValue(changes({ path: "ding.wav", media: picture({ kind: "audio", format: "wav" }) }));
    show();
    expect(await screen.findByText("Both sides changed this sound")).toBeTruthy();
    expect(document.querySelectorAll(".conflict-whole-side audio")).toHaveLength(2);
  });

  it("shows what each side changed in one git doesn't merge, and says why it's whole", async () => {
    const line = (text: string) => changes({ media: null, binary: false, hunks: [{ section: "", lines: [{ kind: "added", old: null, new: 1, text }] }] });
    diff.mockImplementation(async (_path, source) => line(source.kind === "conflict" && source.to === "mine" ? "idb 8.0" : "idb 7.1"));
    const { side } = show({ because: "notMerged" });
    expect(await screen.findByText("Git doesn't merge files like this one, so you can only keep one of them")).toBeTruthy();
    expect(heading()).toBe("Both sides changed this file");
    expect(await side("mine").findByText("idb 8.0")).toBeTruthy();
    expect(await side("theirs").findByText("idb 7.1")).toBeTruthy();
    expect(diff).toHaveBeenCalledWith("/work/notebook", { kind: "conflict", from: "base", to: "theirs" }, "assets/coin.png");
  });

  it("gives the sizes of one that isn't text, and still takes a side when it can't be read", async () => {
    diff.mockResolvedValue(changes({ media: null }));
    show();
    expect(await screen.findAllByText("2 KB → 3 KB")).toHaveLength(2);
    diff.mockRejectedValue("Couldn't read it");
    const again = show();
    expect((await screen.findAllByText("Couldn't read it")).length).toBe(2);
    await again.user.keyboard("2");
    expect(again.ran).toEqual([{ kind: "resolveConflicts", paths: ["assets/coin.png"], keep: "theirs" }]);
  });
});
