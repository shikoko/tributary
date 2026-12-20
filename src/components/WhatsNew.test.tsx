// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { PICTURES_ONLINE, RELEASES } from "../lib/whatsNew";
import { act, person, render, screen } from "../test/interface";
import { WhatsNewDialog } from "./WhatsNew";

const release = (version: string) => RELEASES.find((each) => each.version === version)!;
const picture = () => document.querySelector<HTMLImageElement>(".wn-picture");

describe("What's New", () => {
  it("shows the newest release's pictures from the app itself", () => {
    render(<WhatsNewDialog releases={[RELEASES[0]]} onClose={() => {}} />);
    expect(picture()?.getAttribute("src")?.startsWith(PICTURES_ONLINE)).toBe(false);
  });

  it("shows an older release's from GitHub, at its tag, and the lanes when one can't load", async () => {
    const you = person();
    render(<WhatsNewDialog releases={[release("0.21.0")]} onClose={vi.fn()} />);
    const first = picture()!;
    expect(first.getAttribute("src")).toMatch(/^https:\/\/raw\.githubusercontent\.com\/shikoko\/tributary\/v0\.21\.0\/docs\/release-notes\/v0\.21\.0\/[\w-]+\.webp$/);
    expect(first.alt).not.toBe("");
    // Without the internet.
    act(() => {
      first.dispatchEvent(new Event("error"));
    });
    expect(picture()).toBeNull();
    expect(document.querySelector(".wn-art")).not.toBeNull();
    // The next one is tried in its turn.
    await you.click(screen.getByRole("button", { name: "Next" }));
    expect(picture()?.getAttribute("src")).toContain("/v0.21.0/docs/release-notes/v0.21.0/");
  });
});
