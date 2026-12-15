import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SiteChip } from "./DetailsSite";

describe("the site's chip beside a section's heading", () => {
  it("is a quiet label when there's no page to open", () => {
    const html = renderToStaticMarkup(<SiteChip site="GitHub" />);
    expect(html.startsWith('<span class="site-chip">')).toBe(true);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("site-chip-arrow");
    expect(html).toContain('<span class="chip-text">GitHub</span>');
  });

  it("is a button that says where it goes, with an arrow for hover and focus, when there is", () => {
    const url = "https://github.com/acme/notebook/pull/12/checks";
    const html = renderToStaticMarkup(<SiteChip site="GitHub" url={url} title="Open the checks on GitHub" />);
    expect(html.startsWith('<button type="button" class="site-chip opens"')).toBe(true);
    expect(html).toContain('title="Open the checks on GitHub"');
    // Its name for screen readers says what it does, not only the site's name.
    expect(html).toContain('aria-label="Open the checks on GitHub"');
    expect(html).toContain(`data-url="${url}"`);
    expect(html).toContain('class="site-chip-arrow"');
    // The words before the arrow, so the arrow lines up with them (buttons.css).
    expect(html.indexOf("chip-text")).toBeLessThan(html.indexOf("site-chip-arrow"));
  });

  it("opens its page when clicked (Enter and Space click a button too)", () => {
    const openUrl = vi.fn();
    const url = "https://gitlab.com/acme/notebook/-/merge_requests/12/pipelines";
    const button = SiteChip({ site: "GitLab", url, title: "Open the checks on GitLab", openUrl }) as ReactElement<{ onClick: () => void }>;
    button.props.onClick();
    expect(openUrl).toHaveBeenCalledWith(url);
  });

  it("shows GitHub's mark for GitHub alone", () => {
    for (const [site, url] of [
      ["GitLab", "https://gitlab.com/acme/notebook/-/merge_requests/12/pipelines"],
      ["Bitbucket", "https://bitbucket.org/northwind/atlas-ui/pull-requests/5"],
      ["Codeberg", "https://codeberg.org/acme/notebook/pulls/12"],
    ]) {
      const html = renderToStaticMarkup(<SiteChip site={site} url={url} title={`Open the checks on ${site}`} />);
      expect(html.match(/<svg/g), site).toHaveLength(1);
      expect(html).toContain(`<span class="chip-text">${site}</span>`);
    }
    const github = renderToStaticMarkup(<SiteChip site="GitHub" url="https://github.com/acme/notebook/pull/12/checks" title="Open the checks on GitHub" />);
    expect(github.match(/<svg/g)).toHaveLength(2);
  });
});
