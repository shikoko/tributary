// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, runAction, type Action } from "../api";
import { later, person, render, screen } from "../test/interface";
import { ConfirmDialog } from "./ConfirmDialog";

vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), runAction: vi.fn() }));
const run = vi.mocked(runAction);
const REPO = "/home/maya/notebook";
const DELETE: Action = { kind: "deleteBranch", name: "feature/tour", force: false };
const FORCE: Action = { kind: "deleteBranch", name: "feature/tour", force: true };

function draw(more: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onDone = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmDialog repoPath={REPO} title="Delete feature/tour?" confirmLabel="Delete" busyLabel="Deleting…" danger action={DELETE} onCancel={onCancel} onDone={onDone} {...more}>
      <p>It isn't merged anywhere.</p>
    </ConfirmDialog>,
  );
  return { onDone, onCancel };
}

beforeEach(() => {
  run.mockReset();
});

describe("asking before doing something", () => {
  it("shows what it's about, with Cancel to hand", async () => {
    const you = person();
    const { onCancel } = draw();
    expect(screen.getByRole("alertdialog", { name: "Delete feature/tour?" }).textContent).toContain("It isn't merged anywhere.");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Delete" }).className).toBe("danger-button");
    await you.keyboard("{Enter}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs it, says so while it runs, then hands back what it said", async () => {
    const you = person();
    const answer = later<string>();
    run.mockReturnValue(answer.promise);
    const { onDone } = draw();
    await you.click(screen.getByRole("button", { name: "Delete" }));
    expect(run).toHaveBeenCalledWith(REPO, DELETE);
    expect(screen.getByRole("button", { name: "Deleting…" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true);
    answer.resolve("Deleted feature/tour");
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Deleted feature/tour"));
  });

  it("shows git's error, and offers the other way it's given for it", async () => {
    const you = person();
    run.mockImplementationOnce(async () => {
      throw new AppError("The branch feature/tour is not fully merged.");
    });
    run.mockResolvedValueOnce("Deleted feature/tour");
    const retryFor = vi.fn((error: AppError) => (error.message.includes("not fully merged") ? { label: "Delete anyway", action: FORCE } : null));
    const { onDone } = draw({ retryFor });
    await you.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("The branch feature/tour is not fully merged.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete" }).hasAttribute("disabled")).toBe(false);
    await you.click(screen.getByRole("button", { name: "Delete anyway" }));
    expect(run).toHaveBeenLastCalledWith(REPO, FORCE);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Deleted feature/tour"));
  });

  it("offers nothing else for an error it has no other way for", async () => {
    const you = person();
    run.mockImplementation(async () => {
      throw new AppError("The repository is locked.");
    });
    draw({ retryFor: () => null });
    await you.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("The repository is locked.");
    expect(screen.queryByRole("button", { name: "Delete anyway" })).toBeNull();
  });
});
