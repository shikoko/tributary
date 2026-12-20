// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, findCommit } from "../api";
import { later, person, render, screen } from "../test/interface";
import { GoToCommitDialog } from "./GoToCommitDialog";

vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), findCommit: vi.fn() }));
const find = vi.mocked(findCommit);

function draw() {
  const onFound = vi.fn();
  render(<GoToCommitDialog repoPath="/home/maya/notebook" onCancel={() => {}} onFound={onFound} />);
  return { onFound, field: screen.getByRole("textbox", { name: "A commit's id, a branch, a tag, or a day" }), go: screen.getByRole("button", { name: "Go" }) };
}

beforeEach(() => {
  find.mockReset();
});

describe("going to a commit", () => {
  it("goes to what it finds, looked up by the trimmed text", async () => {
    const you = person();
    const found = later<string | null>();
    find.mockReturnValue(found.promise);
    const { field, go, onFound } = draw();
    expect(go.hasAttribute("disabled")).toBe(true);
    await you.type(field, " v1.2 {Enter}");
    expect(find).toHaveBeenCalledWith("/home/maya/notebook", "v1.2");
    expect(go.hasAttribute("disabled")).toBe(true);
    found.resolve("e261439aa1b2c3d4e5f60718293a4b5c6d7e8f90");
    await vi.waitFor(() => expect(onFound).toHaveBeenCalledWith("e261439aa1b2c3d4e5f60718293a4b5c6d7e8f90"));
  });

  it("says when there's nothing by that name, until the text changes", async () => {
    const you = person();
    find.mockResolvedValue(null);
    const { field, go, onFound } = draw();
    await you.type(field, "v9");
    await you.click(go);
    expect(await screen.findByText(`There's no commit, branch or tag called "v9".`)).toBeTruthy();
    expect(onFound).not.toHaveBeenCalled();
    expect(go.hasAttribute("disabled")).toBe(false);
    await you.type(field, ".1");
    expect(screen.queryByText(/There's no commit/)).toBeNull();
  });

  it("shows why looking failed", async () => {
    const you = person();
    find.mockImplementation(async () => {
      throw new AppError("The repository is locked.");
    });
    const { field } = draw();
    await you.type(field, "main{Enter}");
    expect(await screen.findByText("The repository is locked.")).toBeTruthy();
  });
});
