// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { RepoSnapshot } from "../api";
import { person, render, screen } from "../test/interface";
import { ForcePushDialog } from "./ForcePushDialog";

function snapshot(more: Partial<RepoSnapshot> = {}): RepoSnapshot {
  return { headBranch: "feature/tour", upstream: null, remotes: ["fork", "origin"], ...more } as unknown as RepoSnapshot;
}

function draw(more: Partial<Parameters<typeof ForcePushDialog>[0]> = {}) {
  const onPush = vi.fn();
  render(<ForcePushDialog snapshot={snapshot()} onCancel={() => {}} onPush={onPush} {...more} />);
  return onPush;
}

describe("asking before a force push", () => {
  it("names the remote branch it replaces: origin's, when there's no upstream", () => {
    draw();
    const dialog = screen.getByRole("alertdialog", { name: "Force push feature/tour?" });
    expect(dialog.textContent).toContain("origin/feature/tour will be replaced with your local feature/tour.");
    expect(dialog.textContent).toContain("This will remove any commits on origin/feature/tour that aren't on feature/tour.");
  });

  it("names the branch's upstream when it has one", () => {
    draw({ snapshot: snapshot({ upstream: { name: "fork/tour" } as RepoSnapshot["upstream"] }) });
    expect(screen.getByRole("alertdialog").textContent).toContain("fork/tour will be replaced with your local feature/tour.");
  });

  it("keeps others' new commits unless asked, and says what each way does", async () => {
    const you = person();
    const onPush = draw();
    const anyway = screen.getByRole("checkbox", { name: /Also remove commits others pushed/ });
    expect((anyway as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(/the force push stops instead/)).toBeTruthy();
    await you.click(screen.getByRole("button", { name: "Force push" }));
    expect(onPush).toHaveBeenLastCalledWith(false);

    await you.click(anyway);
    expect(screen.getByText(/Their commits are removed too/)).toBeTruthy();
    await you.click(screen.getByRole("button", { name: "Force push anyway" }));
    expect(onPush).toHaveBeenLastCalledWith(true);
  });

  it("starts with others' commits removed too when a safe force push stopped for them, and says why it's asking", () => {
    draw({ overwrite: true, reason: "Someone pushed to origin/feature/tour since you last fetched." });
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("Someone pushed to origin/feature/tour since you last fetched.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Force push anyway" })).toBeTruthy();
  });

  it("asks for a protected branch's name to be typed first", async () => {
    const you = person();
    const onPush = draw({ snapshot: snapshot({ headBranch: "main" }), protectedName: "main" });
    const push = screen.getByRole("button", { name: "Force push" });
    const typed = screen.getByRole("textbox", { name: "Type main to confirm" });
    expect(document.activeElement).toBe(typed);
    expect(push.hasAttribute("disabled")).toBe(true);
    await you.type(typed, "mai");
    expect(push.hasAttribute("disabled")).toBe(true);
    await you.type(typed, "n ");
    expect(push.hasAttribute("disabled")).toBe(false);
    await you.click(push);
    expect(onPush).toHaveBeenCalledWith(false);
  });
});
