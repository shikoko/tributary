// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, runAction } from "../api";
import { later, person, render, screen } from "../test/interface";
import { RenameBranchDialog } from "./RenameBranchDialog";

vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), runAction: vi.fn() }));
const run = vi.mocked(runAction);

function draw() {
  const onDone = vi.fn();
  const onCancel = vi.fn();
  render(<RenameBranchDialog repoPath="/home/maya/notebook" branch="feature/tour" onCancel={onCancel} onDone={onDone} />);
  return { onDone, onCancel, field: screen.getByRole("textbox", { name: "New name" }), rename: screen.getByRole("button", { name: "Rename" }) };
}

beforeEach(() => {
  run.mockReset();
});

describe("renaming a branch", () => {
  it("starts from its name, and only renames it once it's changed", async () => {
    const you = person();
    const { field, rename } = draw();
    expect(screen.getByRole("alertdialog", { name: "Rename feature/tour" })).toBeTruthy();
    expect((field as HTMLInputElement).value).toBe("feature/tour");
    expect(document.activeElement).toBe(field);
    expect(rename.hasAttribute("disabled")).toBe(true);
    await you.clear(field);
    expect(rename.hasAttribute("disabled")).toBe(true);
    await you.type(field, "  feature/tour  ");
    expect(rename.hasAttribute("disabled")).toBe(true);
    await you.clear(field);
    await you.type(field, "feature/welcome-tour");
    expect(rename.hasAttribute("disabled")).toBe(false);
  });

  it("renames it to the trimmed name with Enter, and says it's renaming meanwhile", async () => {
    const you = person();
    const answer = later<string>();
    run.mockReturnValue(answer.promise);
    const { field, onDone } = draw();
    await you.clear(field);
    await you.type(field, " feature/welcome-tour {Enter}");
    expect(run).toHaveBeenCalledWith("/home/maya/notebook", { kind: "renameBranch", name: "feature/tour", newName: "feature/welcome-tour" });
    expect(screen.getByRole("button", { name: "Renaming…" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true);
    // Enter again while it runs doesn't rename it twice.
    await you.type(field, "{Enter}");
    expect(run).toHaveBeenCalledTimes(1);
    answer.resolve("Renamed feature/tour to feature/welcome-tour");
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Renamed feature/tour to feature/welcome-tour", "feature/welcome-tour"));
  });

  it("shows why it couldn't, until the name is changed", async () => {
    const you = person();
    run.mockImplementation(async () => {
      throw new AppError("A branch named main already exists.");
    });
    const { field, onDone } = draw();
    await you.clear(field);
    await you.type(field, "main");
    await you.click(screen.getByRole("button", { name: "Rename" }));
    expect(await screen.findByText("A branch named main already exists.")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Rename" }).hasAttribute("disabled")).toBe(false);
    await you.type(field, "line");
    expect(screen.queryByText(/already exists/)).toBeNull();
  });

  it("closes with Cancel", async () => {
    const you = person();
    const { onCancel } = draw();
    await you.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });
});
