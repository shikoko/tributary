// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { Operation } from "../../api";
import { person, render, screen } from "../../test/interface";
import { ConflictsFixed } from "./ConflictsFixed";

function show({ count = 4, kind = "merge" as Operation["kind"], busy = false, changes = true } = {}) {
  const on = { onCarryOn: vi.fn(), onLookOver: vi.fn(), onClose: vi.fn() };
  render(<ConflictsFixed count={count} kind={kind} busy={busy} {...on} onLookOver={changes ? on.onLookOver : null} />);
  return { ...on, user: person(), said: () => document.querySelector(".conflicts-fixed-body p")!.textContent };
}
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;

describe("once every conflicted file is fixed", () => {
  it("offers to look over the changes, or commit the merge", async () => {
    const { onCarryOn, onLookOver, said, user } = show();
    expect(screen.getByRole("heading", { name: "All 4 files are fixed" })).toBeTruthy();
    expect(said()).toBe("Look over the result, or commit the merge now.");
    await user.click(button("Look over the changes")!);
    expect(onLookOver).toHaveBeenCalledOnce();
    await user.click(button("Commit merge")!);
    expect(onCarryOn).toHaveBeenCalledOnce();
  });

  it("says both when there were two", () => {
    show({ count: 2 });
    expect(screen.getByRole("heading", { name: "Both files are fixed" })).toBeTruthy();
  });

  it("continues a rebase", () => {
    const { said } = show({ count: 1, kind: "rebase" });
    expect(screen.getByRole("heading", { name: "The file is fixed" })).toBeTruthy();
    expect(said()).toBe("Look over the result, or continue now.");
    expect(button("Continue")).toBeTruthy();
    expect(button("Commit merge")).toBeNull();
  });

  it("doesn't offer to look over nothing", () => {
    const { said } = show({ kind: "rebase", changes: false });
    expect(said()).toBe("You can continue now.");
    expect(button("Look over the changes")).toBeNull();
  });

  it("waits while something is running", () => {
    show({ busy: true });
    expect(button("Commit merge")!.disabled).toBe(true);
  });

  it("closes with Esc, and Enter doesn't commit by accident", async () => {
    const { onClose, onCarryOn, user } = show();
    // Enter saved the last file: pressed again, it does nothing here.
    await user.keyboard("{Enter}");
    expect(onCarryOn).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves the keyboard where it's being used", () => {
    const box = document.body.appendChild(document.createElement("textarea"));
    box.focus();
    show();
    expect(document.activeElement).toBe(box);
    box.remove();
  });
});
