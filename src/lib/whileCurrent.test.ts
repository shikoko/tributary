import { describe, expect, it, vi } from "vitest";
import { whileCurrent } from "./whileCurrent";

// The tests run in Node, which reports a rejection nothing handled (the app's window does the same).
declare const process: { once(event: "unhandledRejection", listener: (reason: unknown) => void): void };

/** The next rejection nothing handles. */
function nextUnhandled(): Promise<unknown> {
  return new Promise((resolve) => process.once("unhandledRejection", resolve));
}

/** A promise to answer or fail by hand. */
function asking<T>() {
  let answer!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const asked = new Promise<T>((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { asked, answer, fail };
}

describe("whileCurrent", () => {
  it("hands over the answer while the effect is current", async () => {
    const { asked, answer } = asking<number>();
    const then = vi.fn();
    const failed = vi.fn();
    whileCurrent(asked, then, failed);
    answer(7);
    await asked;
    expect(then).toHaveBeenCalledWith(7);
    expect(failed).not.toHaveBeenCalled();
  });

  it("hands over the failure while the effect is current", async () => {
    const { asked, fail } = asking<number>();
    const then = vi.fn();
    const failed = vi.fn();
    whileCurrent(asked, then, failed);
    const problem = new Error("no such commit");
    fail(problem);
    await asked.catch(() => {});
    expect(failed).toHaveBeenCalledWith(problem);
    expect(then).not.toHaveBeenCalled();
  });

  it("drops an answer that comes after the cleanup", async () => {
    const { asked, answer } = asking<string>();
    const then = vi.fn();
    const stop = whileCurrent(asked, then, vi.fn());
    stop();
    answer("late");
    await asked;
    expect(then).not.toHaveBeenCalled();
  });

  it("drops a failure that comes after the cleanup", async () => {
    const { asked, fail } = asking<string>();
    const failed = vi.fn();
    const stop = whileCurrent(asked, vi.fn(), failed);
    stop();
    fail(new Error("gone"));
    await asked.catch(() => {});
    expect(failed).not.toHaveBeenCalled();
  });

  it("leaves a failure unhandled without a failure handler, even after the cleanup", async () => {
    const { asked, fail } = asking<string>();
    const problem = new Error("unreadable");
    const unhandled = nextUnhandled();
    whileCurrent(asked, vi.fn())();
    fail(problem);
    await expect(unhandled).resolves.toBe(problem);
  });

  it("leaves a throw in the answer's handler unhandled, rather than calling it a failure", async () => {
    const { asked, answer } = asking<string>();
    const failed = vi.fn();
    const bug = new Error("bug");
    const unhandled = nextUnhandled();
    whileCurrent(
      asked,
      () => {
        throw bug;
      },
      failed,
    );
    answer("found");
    await expect(unhandled).resolves.toBe(bug);
    expect(failed).not.toHaveBeenCalled();
  });

  it("keeps the later of two requests when the first answers last", async () => {
    const first = asking<string>();
    const second = asking<string>();
    const shown: string[] = [];
    const stopFirst = whileCurrent(first.asked, (answer) => shown.push(answer), vi.fn());
    // The effect runs again (say, another file is picked) before the first answer comes.
    stopFirst();
    whileCurrent(second.asked, (answer) => shown.push(answer), vi.fn());
    second.answer("b.txt");
    first.answer("a.txt");
    await Promise.all([first.asked, second.asked]);
    expect(shown).toEqual(["b.txt"]);
  });
});
