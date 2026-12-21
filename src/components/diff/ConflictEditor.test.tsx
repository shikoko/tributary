// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { conflictText, type Action } from "../../api";
import { person, render, screen, waitFor } from "../../test/interface";
import { ConflictEditor } from "./ConflictEditor";

vi.mock("../../api", async (original) => ({ ...(await original<typeof import("../../api")>()), conflictText: vi.fn() }));
const read = vi.mocked(conflictText);

beforeEach(() => {
  read.mockReset();
});

const TEXT = "<<<<<<< 1a2b3c4\nconst VERSION = 3;\n=======\nconst VERSION = 4;\n>>>>>>> 5d6e7f8\n";

async function show(theirsFirst: boolean) {
  read.mockResolvedValue({ text: TEXT, reason: null, theirsFirst });
  const ran: Action[] = [];
  render(<ConflictEditor repoPath="/work/notebook" path="src/store.ts" mine="feature/sync" theirs="main" version={0} run={(action) => void ran.push(action)} />);
  await screen.findByText("Save and mark resolved");
  const side = (name: "mine" | "theirs") => document.querySelector(`.conflict-side.${name} pre`)?.textContent;
  return { ran, side, user: person() };
}

describe("fixing a file's conflicts", () => {
  it("shows the lines under the side they're from", async () => {
    const { side } = await show(false);
    expect(side("mine")).toBe("const VERSION = 3;");
    expect(side("theirs")).toBe("const VERSION = 4;");
  });

  it("keeps your branch's lines as mine while rebasing", async () => {
    const { ran, side, user } = await show(true);
    expect(side("mine")).toBe("const VERSION = 4;");
    expect(side("theirs")).toBe("const VERSION = 3;");
    await user.click(screen.getByRole("button", { name: "Mine" }));
    await user.click(screen.getByRole("button", { name: "Save and mark resolved" }));
    await waitFor(() => expect(ran).toEqual([{ kind: "resolveWithText", file: "src/store.ts", text: "const VERSION = 4;\n" }]));
  });
});
