import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import english from "../i18n/locales/en.json";
import { applyMessages, ENGLISH } from "../i18n";
import type { Outcome } from "./generated";

const invoked = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invoked }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

import { inLanguage, runAction, runActionFor } from "./actions";

const pushed: Outcome = {
  message: "Pushed main to origin",
  said: { key: "done.pushedBranchToRemote", values: { branch: "main", remote: "origin" } },
} as Outcome;

describe("an action's message", () => {
  beforeEach(() => {
    invoked.mockReset();
  });
  afterEach(() => applyMessages(ENGLISH, english));

  it("is in the language in use when the backend said it as a phrase", async () => {
    applyMessages("fr", { "done.pushedBranchToRemote": "PUSHED {branch} TO {remote}" });
    invoked.mockResolvedValue(pushed);
    expect(await runAction("/repo", { kind: "push", force: false } as never)).toBe("PUSHED main TO origin");
    expect((await runActionFor("/repo", { kind: "push", force: false } as never)).said).toEqual(pushed.said);
  });

  it("stays the backend's English without a phrase, or with one English doesn't have", () => {
    applyMessages("fr", { "done.pushedBranchToRemote": "PUSHED {branch} TO {remote}" });
    const plain = { message: "Opened the terminal" } as Outcome;
    expect(inLanguage(plain)).toBe(plain);
    const unknown = { ...pushed, said: { key: "done.noSuchPhrase", values: {} } };
    expect(inLanguage(unknown).message).toBe("Pushed main to origin");
  });
});
