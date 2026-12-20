// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { person, render, screen } from "../test/interface";
import { Dialog } from "./Dialog";

function draw(props: Partial<Parameters<typeof Dialog>[0]> = {}) {
  const onCancel = vi.fn();
  render(
    <Dialog title="Rename main" onCancel={onCancel} buttons={<button>Rename</button>} {...props}>
      <input aria-label="New name" />
    </Dialog>,
  );
  return onCancel;
}

describe("a dialog", () => {
  it("is named by its title and takes the focus", () => {
    draw();
    const dialog = screen.getByRole("alertdialog", { name: "Rename main" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(dialog);
  });

  it("closes with Esc, or a click outside it", async () => {
    const you = person();
    const onCancel = draw();
    await you.click(screen.getByRole("textbox", { name: "New name" }));
    await you.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    await you.click(document.querySelector(".dialog-backdrop")!);
    expect(onCancel).toHaveBeenCalledTimes(2);
    // A click inside it doesn't.
    await you.click(screen.getByRole("alertdialog"));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("stays open while it's busy", async () => {
    const you = person();
    const onCancel = draw({ busy: true });
    await you.click(screen.getByRole("textbox", { name: "New name" }));
    await you.keyboard("{Escape}");
    await you.click(document.querySelector(".dialog-backdrop")!);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("keeps Tab and Shift+Tab inside it", async () => {
    const you = person();
    draw();
    const field = screen.getByRole("textbox", { name: "New name" });
    const button = screen.getByRole("button", { name: "Rename" });
    await you.click(field);
    await you.tab();
    expect(document.activeElement).toBe(button);
    await you.tab();
    expect(document.activeElement).toBe(field);
    await you.tab({ shift: true });
    expect(document.activeElement).toBe(button);
  });

  it("gives the focus back to what had it when it closes", () => {
    const behind = document.createElement("button");
    document.body.append(behind);
    behind.focus();
    const { unmount } = render(
      <Dialog title="Rename main" onCancel={() => {}} buttons={null}>
        <p>Pick a name.</p>
      </Dialog>,
    );
    expect(document.activeElement).not.toBe(behind);
    unmount();
    expect(document.activeElement).toBe(behind);
    behind.remove();
  });

  it("shows an error with its action, and a close button when asked", async () => {
    const you = person();
    const retry = vi.fn();
    const onCancel = draw({ error: "Your changes are in the way.", errorAction: { label: "Stash changes and retry", onClick: retry }, closable: true });
    expect(screen.getByText("Your changes are in the way.")).toBeTruthy();
    await you.click(screen.getByRole("button", { name: "Stash changes and retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
    await you.click(screen.getByRole("button", { name: "Close" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
