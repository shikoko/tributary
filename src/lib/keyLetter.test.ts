import { describe, expect, it } from "vitest";
import { keyLetter } from "./keyLetter";

describe("the letter a key stands for", () => {
  it("is the one it types, whatever the case and wherever it is on the keyboard", () => {
    expect(keyLetter({ key: "s", code: "KeyS" })).toBe("s");
    expect(keyLetter({ key: "S", code: "KeyS" })).toBe("s");
    // Colemak has S where a QWERTY keyboard has D.
    expect(keyLetter({ key: "s", code: "KeyD" })).toBe("s");
  });

  it("is the Latin one in its place on a keyboard with other letters", () => {
    expect(keyLetter({ key: "ы", code: "KeyS" })).toBe("s");
    expect(keyLetter({ key: "Г", code: "KeyU" })).toBe("u");
  });

  it("is none for a key that types nothing", () => {
    expect(keyLetter({ key: "Escape", code: "Escape" })).toBeNull();
    expect(keyLetter({ key: "Shift", code: "ShiftLeft" })).toBeNull();
  });
});
