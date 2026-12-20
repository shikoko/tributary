import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ENABLE_COPR, UpdatedElsewhere } from "./AboutDialog";

/** The text a person reads, without the markup. */
function words(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/&#x27;/g, "'").trim();
}

describe("About Tributary, in a copy that doesn't update itself", () => {
  it("says dnf keeps a copy from the .rpm up to date, once Tributary's repository is on", () => {
    const html = renderToStaticMarkup(<UpdatedElsewhere by="dnf" />);
    expect(words(html)).toBe("dnf keeps Tributary up to date It's updated with the rest of your system, from Tributary's repository.");
    expect(html).toContain("about-status current");
    expect(html).not.toContain("<button");
  });

  it("gives the command that turns the repository on, with a button that copies it", () => {
    const html = renderToStaticMarkup(<UpdatedElsewhere by="dnfWithoutRepository" />);
    expect(words(html)).toContain("Turn on updates");
    expect(words(html)).toContain("Run this once in a terminal, and dnf keeps Tributary up to date with the rest of your system.");
    expect(html).toContain(`<code>${ENABLE_COPR}</code>`);
    expect(ENABLE_COPR).toBe("sudo dnf copr enable shikoko/tributary");
    expect(html).toContain('aria-label="Copy the command"');
  });

  it("points anything else to the releases page", () => {
    const html = renderToStaticMarkup(<UpdatedElsewhere by="nothing" />);
    expect(words(html)).toBe("This copy doesn't update itself New versions are on the releases page. Releases page");
    expect(html).toContain('data-url="https://github.com/shikoko/tributary/releases"');
  });

  it("never mentions checking, betas or GitHub's releases being asked", () => {
    for (const by of ["dnf", "dnfWithoutRepository", "nothing"] as const) {
      const text = words(renderToStaticMarkup(<UpdatedElsewhere by={by} />));
      expect(text).not.toMatch(/check|beta|up to date\b.*checked/i);
    }
  });
});
