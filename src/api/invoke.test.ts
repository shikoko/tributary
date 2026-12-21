import { afterEach, describe, expect, it, vi } from "vitest";
import english from "../i18n/locales/en.json";
import { applyMessages, ENGLISH } from "../i18n";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { AppError, asAppError } from "./invoke";

describe("a failure from the backend", () => {
  afterEach(() => applyMessages(ENGLISH, english));

  it("reads in the language in use when the backend said it as a phrase", () => {
    applyMessages("fr", { "failed.theresNoTagCalledName": "NO TAG {name}." });
    const error = asAppError({ message: "There's no tag called v1.2.", kind: null, said: { key: "failed.theresNoTagCalledName", values: { name: "v1.2" } } });
    expect(error).toBeInstanceOf(AppError);
    expect(error.message).toBe("NO TAG v1.2.");
    expect(error.kind).toBeNull();
  });

  it("keeps the backend's English without a phrase, or with one English doesn't have", () => {
    applyMessages("fr", { "failed.theresNoTagCalledName": "NO TAG {name}." });
    expect(asAppError({ message: "fatal: bad object", kind: null }).message).toBe("fatal: bad object");
    expect(asAppError({ message: "Gone.", kind: { kind: "cancelled" }, said: { key: "failed.noSuchPhrase", values: {} } })).toMatchObject({ message: "Gone.", kind: { kind: "cancelled" } });
  });
});
