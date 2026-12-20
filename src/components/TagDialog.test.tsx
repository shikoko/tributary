// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, runAction } from "../api";
import { commitRow, person, render, screen } from "../test/interface";
import { TagDialog } from "./TagDialog";

vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), runAction: vi.fn() }));
const run = vi.mocked(runAction);
const REPO = "/home/maya/notebook";
const COMMIT = commitRow("Add the welcome tour");

function draw(remote: string | null = "origin") {
  const onDone = vi.fn();
  render(<TagDialog repoPath={REPO} target={COMMIT} remote={remote} onCancel={() => {}} onDone={onDone} />);
  return { onDone, name: screen.getByRole("textbox", { name: "Name" }), message: screen.getByRole("textbox", { name: "Message (optional)" }) };
}

beforeEach(() => {
  run.mockReset();
});

describe("making a tag", () => {
  it("says which commit it goes on, and needs a name", async () => {
    const you = person();
    const { name } = draw();
    expect(screen.getByRole("alertdialog", { name: "New tag" }).querySelector("p")?.textContent).toBe("On e261439 Add the welcome tour");
    const create = screen.getByRole("button", { name: "Create tag" });
    expect(create.hasAttribute("disabled")).toBe(true);
    await you.type(name, "   ");
    expect(create.hasAttribute("disabled")).toBe(true);
    await you.type(name, "v1.2.0");
    expect(create.hasAttribute("disabled")).toBe(false);
  });

  it("makes a lightweight tag without a message", async () => {
    const you = person();
    run.mockResolvedValue("Created tag v1.2.0");
    const { name, onDone } = draw();
    await you.type(name, " v1.2.0 {Enter}");
    expect(run).toHaveBeenCalledWith(REPO, { kind: "createTag", name: "v1.2.0", id: COMMIT.id, message: null });
    expect(screen.getByRole("button", { name: "Creating…" }).hasAttribute("disabled")).toBe(true);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Created tag v1.2.0", "v1.2.0"));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("makes an annotated tag with a message", async () => {
    const you = person();
    run.mockResolvedValue("Created tag v1.2.0");
    const { name, message } = draw();
    await you.type(name, "v1.2.0");
    await you.type(message, "  The first release  ");
    await you.click(screen.getByRole("button", { name: "Create tag" }));
    expect(run).toHaveBeenCalledWith(REPO, { kind: "createTag", name: "v1.2.0", id: COMMIT.id, message: "The first release" });
  });

  it("pushes it to the remote when asked, and says so", async () => {
    const you = person();
    run.mockResolvedValueOnce("Created tag v1.2.0").mockResolvedValueOnce("Pushed v1.2.0");
    const { name, onDone } = draw();
    await you.click(screen.getByRole("checkbox", { name: "Push it to origin" }));
    await you.type(name, "v1.2.0{Enter}");
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Created tag v1.2.0 and pushed it to origin", "v1.2.0"));
    expect(run).toHaveBeenNthCalledWith(2, REPO, { kind: "pushTag", name: "v1.2.0", remote: "origin" });
  });

  it("says the tag was made when only pushing it failed", async () => {
    const you = person();
    run.mockResolvedValueOnce("Created tag v1.2.0").mockImplementationOnce(async () => {
      throw new AppError("The remote refused the tag.");
    });
    const { name, onDone } = draw();
    await you.click(screen.getByRole("checkbox", { name: "Push it to origin" }));
    await you.type(name, "v1.2.0{Enter}");
    const error = await screen.findByText(/pushing it failed/);
    expect(error.textContent).toBe("Created tag v1.2.0, but pushing it failed:\n\nThe remote refused the tag.");
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Create tag" }).hasAttribute("disabled")).toBe(false);
  });

  it("doesn't offer pushing without a remote", () => {
    draw(null);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
