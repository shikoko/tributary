import { describe, expect, it } from "vitest";
import { ENTER_PX, LEAVE_PX, direction, drawnScale, enterFrames, leaveFrames, moved, placeIn, placeStyle, slideFrames } from "./switchSlide";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });

describe("where a switch's button is, for its highlight", () => {
  it("is measured from the switch's padding edge, inside its border", () => {
    expect(placeIn(box(130.5, 42.25, 88.4, 25), box(100, 40, 300, 31), 1, 1)).toEqual(box(29.5, 1.25, 88.4, 25));
  });

  it("keeps fractions of a pixel, as the button's own background had them", () => {
    expect(placeIn(box(10.375, 0, 61.625, 25), box(0, 0, 200, 25)).left).toBe(10.375);
  });

  it("is in the switch's own pixels while it's drawn larger or smaller (a panel growing open)", () => {
    expect(placeIn(box(120, 20, 50, 12.5), box(100, 10, 150, 15), 1, 1, 0.5)).toEqual(box(39, 19, 100, 25));
  });

  it("counts a switch within a pixel of its layout width as drawn at its size", () => {
    expect(drawnScale(200.4, 200)).toBe(1);
    expect(drawnScale(199.6, 200)).toBe(1);
    expect(drawnScale(190, 200)).toBe(0.95);
    expect(drawnScale(10, 0)).toBe(1);
  });
});

describe("the highlight sliding", () => {
  it("goes from the last button's place to the picked one's", () => {
    expect(slideFrames(box(2, 2, 90, 25), box(92, 2, 104.5, 25))).toEqual([
      { left: "2px", top: "2px", width: "90px", height: "25px" },
      { left: "92px", top: "2px", width: "104.5px", height: "25px" },
    ]);
  });

  it("is put straight over the button, as CSS", () => {
    expect(placeStyle(box(0.5, 2, 61.25, 25))).toEqual({ left: "0.5px", top: "2px", width: "61.25px", height: "25px" });
  });

  it("moves only when the place changes by more than rounding", () => {
    expect(moved(box(2, 2, 90, 25), box(2.001, 2, 90, 25))).toBe(false);
    expect(moved(box(2, 2, 90, 25), box(92, 2, 90, 25))).toBe(true);
    expect(moved(box(2, 2, 90, 25), box(2, 2, 91, 25))).toBe(true);
    // A switch whose buttons wrap onto a second row (the forks' sites).
    expect(moved(box(2, 2, 90, 25), box(2, 29, 90, 25))).toBe(true);
  });
});

describe("a tab's list fading across", () => {
  const tabs = ["actions", "commands", "custom"] as const;

  it("goes the way of the tab picked: on along the row, or back", () => {
    expect(direction(tabs, "actions", "commands")).toBe(1);
    expect(direction(tabs, "actions", "custom")).toBe(1);
    expect(direction(tabs, "custom", "actions")).toBe(-1);
    expect(direction(tabs, "commands", "actions")).toBe(-1);
  });

  it("fades the last list out a little way back from the side the next comes in from", () => {
    expect(leaveFrames(1)).toEqual([
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: `translateX(${-LEAVE_PX}px)` },
    ]);
    expect(leaveFrames(-1)[1].transform).toBe(`translateX(${LEAVE_PX}px)`);
  });

  it("brings the next list in from the side of the tab picked, fading in", () => {
    expect(enterFrames(1)).toEqual([
      { opacity: 0, transform: `translateX(${ENTER_PX}px)` },
      { opacity: 1, transform: "none" },
    ]);
    expect(enterFrames(-1)[0].transform).toBe(`translateX(${-ENTER_PX}px)`);
  });

  it("moves only a little: less than a tab's width", () => {
    expect(LEAVE_PX).toBeLessThan(ENTER_PX);
    expect(ENTER_PX).toBeLessThanOrEqual(32);
  });
});
