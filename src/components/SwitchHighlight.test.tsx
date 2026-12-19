import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SwitchHighlight } from "./SwitchHighlight";

describe("a switch's sliding highlight", () => {
  it("starts hidden, so the picked button has its own background until it's placed", () => {
    const html = renderToStaticMarkup(
      <div className="diff-switch">
        <SwitchHighlight on="details" />
        <button className="selected">Details</button>
        <button>Changes</button>
      </div>,
    );
    expect(html).toBe('<div class="diff-switch"><span class="switch-highlight" aria-hidden="true" hidden=""></span><button class="selected">Details</button><button>Changes</button></div>');
  });

  it("isn't read out: the picked button says it's picked", () => {
    expect(renderToStaticMarkup(<SwitchHighlight on={1} />)).toContain('aria-hidden="true"');
  });
});
