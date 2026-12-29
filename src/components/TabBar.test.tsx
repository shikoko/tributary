// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { person, render, screen } from "../test/interface";
import { TabBar } from "./TabBar";

const tabs = [
  { path: "/work/notebook", name: "notebook" },
  { path: "/work/studio", name: "studio" },
];

function shown(open = tabs) {
  const nothing = () => {};
  const [onClose, onSelect] = [vi.fn(), vi.fn()];
  render(<TabBar tabs={open} activePath={open[0].path} startTab={false} onSelect={onSelect} onClose={onClose} onMove={nothing} onCloseStart={nothing} onNew={nothing} />);
  return { onClose, onSelect };
}

const tab = (name: string) => screen.getByRole("tab", { name });

describe("closing a repository from its tab", () => {
  it("has an X on every tab, the only one open too", () => {
    shown();
    for (const { name } of tabs) expect(tab(name).querySelector(".tab-close")).not.toBeNull();
  });

  it("closes the only repository open with its X", async () => {
    const { onClose } = shown([tabs[0]]);
    await person().click(tab("notebook").querySelector(".tab-close")!);
    expect(onClose).toHaveBeenCalledExactlyOnceWith("/work/notebook");
  });

  it("closes the tab whose X is clicked, without switching to it first", async () => {
    const { onClose, onSelect } = shown();
    await person().click(tab("studio").querySelector(".tab-close")!);
    expect(onClose).toHaveBeenCalledExactlyOnceWith("/work/studio");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("closes with a middle-click", async () => {
    const { onClose, onSelect } = shown();
    await person().pointer({ target: tab("studio"), keys: "[MouseMiddle]" });
    expect(onClose).toHaveBeenCalledExactlyOnceWith("/work/studio");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("closes with Delete, from the keyboard", async () => {
    const { onClose } = shown();
    tab("notebook").focus();
    await person().keyboard("{Delete}");
    expect(onClose).toHaveBeenCalledExactlyOnceWith("/work/notebook");
  });
});
