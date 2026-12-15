import { describe, expect, it } from "vitest";
import type { GitPrompt, GitQuestion } from "../api";
import { account, answerFor, canAnswer, fieldsFor, keyName, withPrompt, withoutPrompt } from "./gitPrompts";

const passphrase: GitQuestion = { kind: "passphrase", key: "/home/maya/.ssh/id_ed25519" };
const signIn: GitQuestion = { kind: "signIn", host: "gitlab.com" };
const newHost: GitQuestion = { kind: "newHost", host: "gitlab.com", keyType: "ED25519", fingerprint: "SHA256:eUXG" };

function prompt(id: number, question: GitQuestion = passphrase): GitPrompt {
  return { id, question, folder: "/home/maya/notebook", command: "fetch", again: false };
}

describe("the questions waiting", () => {
  it("asks them oldest first, each once, and drops one once it's answered or gone", () => {
    let waiting = withPrompt([], prompt(1));
    waiting = withPrompt(waiting, prompt(2, signIn));
    waiting = withPrompt(waiting, prompt(1));
    expect(waiting.map((p) => p.id)).toEqual([1, 2]);
    expect(withoutPrompt(waiting, 1).map((p) => p.id)).toEqual([2]);
    expect(withoutPrompt(waiting, 7)).toEqual(waiting);
  });
});

describe("what a question asks for", () => {
  it("names an SSH key by its file", () => {
    expect(keyName("/home/maya/.ssh/id_ed25519")).toBe("id_ed25519");
    expect(keyName("C:\\Users\\maya\\.ssh\\work")).toBe("work");
    expect(keyName(null)).toBeNull();
  });

  it("asks for a user name with the password for a site, and nothing to type for a new server", () => {
    expect(fieldsFor(signIn)).toBe("nameAndSecret");
    expect(fieldsFor(passphrase)).toBe("secret");
    expect(fieldsFor({ kind: "password", host: "example.com", user: "git" })).toBe("secret");
    expect(fieldsFor(newHost)).toBe("none");
    expect(fieldsFor({ kind: "touch", text: "Confirm user presence" })).toBe("none");
  });

  it("can't be sent empty, but a yes is always ready and a notice is never answered", () => {
    expect(canAnswer(passphrase, "", "")).toBe(false);
    expect(canAnswer(passphrase, "", "rosa")).toBe(true);
    expect(canAnswer(signIn, "maya", "")).toBe(false);
    expect(canAnswer(signIn, "  ", "rosa")).toBe(false);
    expect(canAnswer(signIn, "maya", "rosa")).toBe(true);
    expect(canAnswer(newHost, "", "")).toBe(true);
    expect(canAnswer({ kind: "touch", text: "Confirm user presence" }, "", "")).toBe(false);
    // Something git asks in its own words may be answered with nothing.
    expect(canAnswer({ kind: "other", text: "Verification code:" }, "", "")).toBe(true);
  });

  it("sends git the user name with the password, a yes, or what was typed as it is", () => {
    expect(answerFor(signIn, " maya ", "rosa")).toEqual({ text: "maya", password: "rosa" });
    expect(answerFor(newHost, "", "")).toEqual({ text: "yes" });
    expect(answerFor({ kind: "confirm", text: "Allow use of key?" }, "", "")).toEqual({ text: "yes" });
    // Spaces in a passphrase are part of it.
    expect(answerFor(passphrase, "", " rosa ")).toEqual({ text: " rosa " });
  });

  it("says whose password it is", () => {
    expect(account({ kind: "password", host: "example.com", user: "git" })).toBe("git@example.com");
    expect(account({ kind: "password", host: "example.com", user: null })).toBe("example.com");
  });
});
