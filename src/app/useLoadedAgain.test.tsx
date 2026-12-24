// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, person, render, screen, waitFor } from "../test/interface";
import { useLoadedAgain } from "./useLoadedAgain";

const { takeLoadedAgain, reportProblem } = vi.hoisted(() => ({ takeLoadedAgain: vi.fn<() => Promise<boolean>>(), reportProblem: vi.fn(async () => null) }));
vi.mock("../api", async (original) => ({ ...(await original<typeof import("../api")>()), takeLoadedAgain, reportProblem }));

const diagnostics = vi.fn();
function Window() {
  return <main>{useLoadedAgain(diagnostics)}</main>;
}

beforeEach(() => {
  takeLoadedAgain.mockReset();
  reportProblem.mockClear();
  diagnostics.mockReset();
});

describe("the bar after the window was loaded again", () => {
  it("says so, and that nothing was lost", async () => {
    takeLoadedAgain.mockResolvedValue(true);
    render(<Window />);
    const bar = await screen.findByRole("status");
    expect(bar.textContent).toContain("The window stopped responding and was loaded again. Your repositories and changes aren't affected.");
  });

  it("isn't there after an ordinary start", async () => {
    takeLoadedAgain.mockResolvedValue(false);
    render(<Window />);
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stays through a look at Diagnostics, until it's closed", async () => {
    takeLoadedAgain.mockResolvedValue(true);
    render(<Window />);
    const user = person();
    await user.click(await screen.findByRole("button", { name: "Diagnostics" }));
    expect(diagnostics).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("notes it in the problems log when it can't ask", async () => {
    takeLoadedAgain.mockRejectedValue(new Error("no backend"));
    render(<Window />);
    await waitFor(() => expect(reportProblem).toHaveBeenCalledOnce());
    expect(screen.queryByRole("status")).toBeNull();
  });
});
