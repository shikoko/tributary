import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GitPrompt, GitQuestion } from "../api";
import { GitPromptDialog } from "./GitPromptDialog";

function render(question: GitQuestion, again = false): string {
  const prompt: GitPrompt = { id: 1, question, folder: "/home/maya/notebook", command: "fetch", again };
  return renderToStaticMarkup(<GitPromptDialog prompt={prompt} onAnswer={() => {}} />);
}

/** The text a person reads, without the markup. */
function words(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/&#x27;/g, "'");
}

describe("the window git's questions are asked in", () => {
  it("asks for an SSH key's passphrase by the key's name, in a hidden field, and says it isn't kept", () => {
    const html = render({ kind: "passphrase", key: "/home/maya/.ssh/id_ed25519" });
    expect(words(html)).toContain("Unlock your SSH key");
    expect(html).toContain("<b>id_ed25519</b>");
    expect(html).not.toContain("/home/maya/.ssh");
    expect(html.match(/type="password"/g)).toHaveLength(1);
    expect(words(html)).toContain("Used only for what's running now. Tributary doesn't keep it.");
    expect(words(html)).toContain("Unlock");
    expect(words(html)).not.toContain("didn't work");
  });

  it("says when the passphrase was wrong", () => {
    const html = render({ kind: "passphrase", key: null }, true);
    expect(words(html)).toContain("Git needs the passphrase for your SSH key.");
    expect(words(html)).toContain("That passphrase didn't work. Try again.");
    expect(html).toContain('aria-invalid="true"');
  });

  it("asks for a user name and password together for a site", () => {
    const html = render({ kind: "signIn", host: "gitlab.com" });
    expect(words(html)).toContain("Sign in to gitlab.com");
    expect(words(html)).toContain("User name");
    expect(words(html)).toContain("Password or token");
    expect(html.match(/type="password"/g)).toHaveLength(1);
    expect(words(html)).toContain("Tributary doesn't keep them.");
  });

  it("asks for an SSH server's password by its account", () => {
    const html = render({ kind: "password", host: "build.studio.com", user: "maya" });
    expect(html).toContain("<b>maya@build.studio.com</b>");
  });

  it("shows a new server's key to check, with nothing to type", () => {
    const html = render({ kind: "newHost", host: "gitlab.com", keyType: "ED25519", fingerprint: "SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8" });
    expect(words(html)).toContain("Connect to gitlab.com?");
    expect(words(html)).toContain("SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8");
    expect(words(html)).toContain("ED25519");
    expect(html).not.toContain("<input");
    expect(words(html)).toContain("Connect");
  });

  it("tells to touch a security key, and only offers to hide that", () => {
    const html = render({ kind: "touch", text: "Confirm user presence for key ED25519-SK SHA256:x0P8" });
    expect(words(html)).toContain("Touch your security key");
    expect(words(html)).toContain("Confirm user presence for key ED25519-SK");
    expect(html).not.toContain("<input");
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it("shows what ssh or git asks in its own words when it's something else", () => {
    expect(words(render({ kind: "confirm", text: "Allow use of key id_ed25519?" }))).toContain("Allow use of key id_ed25519?");
    const other = render({ kind: "other", text: "Verification code:" });
    expect(words(other)).toContain("Verification code:");
    expect(other).toContain('type="password"');
  });
});
