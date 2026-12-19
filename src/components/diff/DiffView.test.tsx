import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FileChange } from "../../api";
import type { DiffTarget } from "../../lib/diffTargets";
import { DiffView } from "./DiffView";

const target: DiffTarget = {
  file: { path: "src/store.ts", oldPath: null, status: "modified" } as FileChange,
  source: { kind: "commit", id: "a".repeat(40) },
  label: "In aaaaaaa",
};

/** The changes' header, as it first shows (the changes still being read). */
function header(options: { back?: boolean; status?: FileChange["status"] } = {}): string {
  const shown = { ...target, file: { ...target.file, status: options.status ?? "modified" } };
  const html = renderToStaticMarkup(
    <DiffView
      repoPath="/demo/notebook"
      targets={[shown]}
      index={0}
      onIndex={() => {}}
      onClose={() => {}}
      run={() => {}}
      version={0}
      onChooseTool={() => {}}
      sides={{ mine: "main", theirs: "feature/sync" }}
      onBlame={() => {}}
      back={options.back ? { label: "#24 Keep notes readable while offline", onBack: () => {} } : undefined}
    />,
  );
  return /<header class="diff-header">([\s\S]*?)<\/header>/.exec(html)?.[1] ?? "";
}

/** Each button in `html`, from its opening tag to its end. */
function buttons(html: string): string[] {
  return html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? [];
}

/** The button that closes the changes. */
function close(html: string): string | undefined {
  return buttons(html).find((button) => button.includes("diff-close"));
}

describe("the button that closes a file's changes", () => {
  it("has a border, apart from the view's icons, and shows its key", () => {
    const button = close(header());
    expect(button).toBeDefined();
    expect(button).toMatch(/class="outline-button tool-button diff-close"/);
    expect(button).not.toMatch(/icon-button/);
    expect(button).toMatch(/<kbd id="[^"]+" class="diff-close-key"><span class="diff-close-key-label">Esc<\/span><\/kbd>/);
  });

  it("says what it does and its key as its tooltip", () => {
    expect(close(header())).toContain('title="Close (Esc)"');
  });

  it("is named for what it does, then the key it shows, so the words on it are in its name", () => {
    const button = close(header()) ?? "";
    const [name, key] = /aria-labelledby="([^"]*)"/.exec(button)?.[1].split(" ") ?? [];
    // What it does, in words that are hidden: only the key and the cross show.
    const does = new RegExp(`<span id="${name}" hidden="">([^<]*)</span>`).exec(button)?.[1];
    const shows = new RegExp(`<kbd id="${key}" class="diff-close-key"><span class="diff-close-key-label">([^<]*)</span></kbd>`).exec(button)?.[1];
    expect([does, shows].join(" ")).toBe("Close the changes Esc");
    expect(button).not.toContain("aria-label=");
  });

  it("shows the key before the cross", () => {
    const button = close(header()) ?? "";
    expect(button.indexOf("<kbd")).toBeGreaterThan(-1);
    expect(button.indexOf("<kbd")).toBeLessThan(button.indexOf("<svg"));
    expect(button.match(/<svg/g)).toHaveLength(1);
  });

  it("is the last control in the header, after the view's icons", () => {
    const all = buttons(header());
    expect(all[all.length - 1]).toContain("diff-close");
    expect(all.some((button) => button.includes('aria-label="Wrap lines"'))).toBe(true);
    expect(all.some((button) => button.includes('aria-label="Side by side"'))).toBe(true);
  });

  it("keeps its key out of the labels that narrow changes hide", () => {
    // Narrow, the tool button's name (a .button-label) goes, leaving its icon: the key isn't one.
    expect(close(header())).toContain("diff-close-key-label");
    expect(close(header())).not.toContain("button-label");
  });

  it("is the only one, with or without a way back to a pull request", () => {
    for (const html of [header(), header({ back: true })]) {
      expect(buttons(html).filter((button) => button.includes("diff-close"))).toHaveLength(1);
    }
    expect(header({ back: true })).toContain('class="diff-back"');
  });

  it("is there for any file: new, deleted or in a conflict", () => {
    for (const status of ["untracked", "deleted", "conflicted"] as FileChange["status"][]) {
      expect(close(header({ status })), status).toContain("diff-close-key");
    }
  });
});
