// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { person, render, screen } from "../../test/interface";
import { BackToTop, farDown, scrollToTop } from "./BackToTop";

const HEIGHT = 700;

/** A list 700px tall on screen, scrolled to `scrollTop`: where it's told to scroll to is kept in `scrolls`. */
function list(scrollTop: number) {
  const element = document.createElement("div");
  element.tabIndex = 0;
  document.body.append(element);
  Object.defineProperty(element, "clientHeight", { value: HEIGHT });
  const scrolls: { from: number; to: ScrollToOptions }[] = [];
  element.scrollTop = scrollTop;
  element.scrollTo = ((to: ScrollToOptions) => scrolls.push({ from: element.scrollTop, to })) as typeof element.scrollTo;
  return { element, scrolls };
}

const lessMotion = (asked: boolean) => vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: asked && query.includes("reduce") }) as MediaQueryList);

beforeEach(() => {
  lessMotion(false);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("when the button shows", () => {
  it("is once the list is scrolled more than two screens down", () => {
    expect(farDown(0, HEIGHT)).toBe(false);
    expect(farDown(2 * HEIGHT, HEIGHT)).toBe(false);
    expect(farDown(2 * HEIGHT + 1, HEIGHT)).toBe(true);
  });

  it("isn't before the list has been measured", () => {
    expect(farDown(5000, 0)).toBe(false);
  });

  it("is said by its class, which its style hides it without", () => {
    const scroller = { current: list(0).element };
    const { rerender } = render(<BackToTop scroller={scroller} scrollTop={300} height={HEIGHT} scrollbar={12} />);
    const button = screen.getByRole("button", { name: "Back to top" });
    expect(button.classList.contains("shown")).toBe(false);
    rerender(<BackToTop scroller={scroller} scrollTop={9000} height={HEIGHT} scrollbar={12} />);
    expect(button.classList.contains("shown")).toBe(true);
    rerender(<BackToTop scroller={scroller} scrollTop={0} height={HEIGHT} scrollbar={12} />);
    expect(button.classList.contains("shown")).toBe(false);
  });

  it("is beside the scrollbar, however wide that is", () => {
    const scroller = { current: list(0).element };
    const { rerender } = render(<BackToTop scroller={scroller} scrollTop={9000} height={HEIGHT} scrollbar={6} />);
    const button = screen.getByRole("button", { name: "Back to top" });
    expect(button.style.right).toBe("20px");
    rerender(<BackToTop scroller={scroller} scrollTop={9000} height={HEIGHT} scrollbar={15} />);
    expect(button.style.right).toBe("29px");
  });
});

describe("going back to the top", () => {
  it("glides the whole way from a few screens down", () => {
    const { element, scrolls } = list(3 * HEIGHT);
    scrollToTop(element);
    expect(scrolls).toEqual([{ from: 3 * HEIGHT, to: { top: 0, behavior: "smooth" } }]);
  });

  it("glides over the last three screens only from further down", () => {
    const { element, scrolls } = list(360_000);
    scrollToTop(element);
    expect(scrolls).toEqual([{ from: 3 * HEIGHT, to: { top: 0, behavior: "smooth" } }]);
  });

  it("goes there at once when the system asks for less motion", () => {
    lessMotion(true);
    const { element, scrolls } = list(3 * HEIGHT);
    scrollToTop(element);
    expect(scrolls.map(({ to }) => to)).toEqual([{ top: 0, behavior: "auto" }]);
  });

  it("happens on a click, and gives the list the focus for the arrow keys", async () => {
    const { element, scrolls } = list(9000);
    render(<BackToTop scroller={{ current: element }} scrollTop={9000} height={HEIGHT} scrollbar={12} />);
    await person().click(screen.getByRole("button", { name: "Back to top" }));
    expect(scrolls).toHaveLength(1);
    expect(document.activeElement).toBe(element);
  });

  it("happens from the keyboard", async () => {
    const { element, scrolls } = list(9000);
    render(<BackToTop scroller={{ current: element }} scrollTop={9000} height={HEIGHT} scrollbar={12} />);
    screen.getByRole("button", { name: "Back to top" }).focus();
    await person().keyboard("{Enter}");
    expect(scrolls).toHaveLength(1);
    expect(document.activeElement).toBe(element);
  });
});
