import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CommandPlace } from "../lib/customCommands";
import { PlacePicture } from "./PlacePicture";

/** The labels in the picture's menus and palette, in order. */
function labels(html: string): string[] {
  return [...html.matchAll(/class="(?:menu|palette)-label">([^<]*)</g)].map((match) => match[1].replace(/&#x27;/g, "'"));
}

const draw = (place: CommandPlace, more: { direct?: boolean; kind?: "run" | "file" | "web"; name?: string } = {}) =>
  renderToStaticMarkup(<PlacePicture place={place} name={more.name ?? "Build the game code"} kind={more.kind ?? "run"} direct={more.direct ?? false} site="GitLab" />);

describe("a picture of where a custom command is", () => {
  it("is for the eye only, drawn with the app's own palette and menus", () => {
    for (const place of ["palette", "open", "commit", "branch"] as const) {
      const html = draw(place);
      expect(html).toMatch(/^<div class="place-picture" aria-hidden="true" inert="">/);
      expect(html).toContain(`place-in-${place}`);
      expect(html).not.toMatch(/<(?:button|input|a) /);
    }
    expect(draw("palette")).toContain('class="palette place-palette"');
    expect(draw("commit")).toContain('class="context-menu place-menu place-row-menu"');
  });

  it("shows the command picked in the palette, with what was typed to find it", () => {
    const html = draw("palette");
    expect(labels(html)).toEqual(["Build the game code"]);
    expect(html).toContain('<span class="place-typed">build</span>');
    expect(html).toContain('<span class="palette-group">Custom command</span>');
  });

  it("puts it in the Open menu after Show in its folder, before Copy the folder's path", () => {
    const html = draw("open");
    expect(labels(html)).toEqual(["Open on GitLab", expect.stringMatching(/^Show in (Explorer|Finder)$/), "Build the game code", "Copy the folder's path"]);
    expect(html).toMatch(/menu-item open place-lit"><span class="menu-icon">.*?<\/span><span class="menu-label">Build the game code/);
  });

  it("puts it under Custom commands in a commit's or a branch's menu, or in the menu itself", () => {
    expect(labels(draw("commit"))).toEqual(["Copy SHA", "Open on GitLab", "Custom commands", "Build the game code", "Edit custom commands…"]);
    expect(labels(draw("commit", { direct: true }))).toEqual(["Copy SHA", "Open on GitLab", "Build the game code"]);
    expect(labels(draw("branch"))).toEqual(["Highlight main's history", "New branch from main…", "Custom commands", "Build the game code", "Edit custom commands…"]);
    expect(labels(draw("branch", { direct: true }))).toEqual(["Highlight main's history", "New branch from main…", "Build the game code"]);
    // The branch right-clicked.
    expect(draw("branch")).toContain('<span class="place-pill"><span class="chip-text">main</span></span>');
    expect(draw("commit")).toContain('class="place-row lit"');
  });

  it("gives the command the icon of what it does", () => {
    const icon = (kind: "run" | "file" | "web") => /<span class="palette-icon">(<svg[\s\S]*?<\/svg>)/.exec(draw("palette", { kind }))![1];
    expect(new Set([icon("run"), icon("file"), icon("web")]).size).toBe(3);
  });
});
