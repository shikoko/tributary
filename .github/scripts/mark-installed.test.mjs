import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = fileURLToPath(new URL("mark-installed.mjs", import.meta.url));
let folder;
let program;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "mark-installed-"));
  program = join(folder, "tributary.exe");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const mark = () => spawnSync(process.execPath, [script, program], { encoding: "utf8" });

it("changes only the bundle type in the program", () => {
  const around = [Buffer.from([0, 255, 128, 10]), Buffer.from([13, 0, 200])];
  writeFileSync(program, Buffer.concat([around[0], Buffer.from("__TAURI_BUNDLE_TYPE_VAR_UNK"), around[1]]));
  expect(mark().status).toBe(0);
  expect(readFileSync(program)).toEqual(Buffer.concat([around[0], Buffer.from("__TAURI_BUNDLE_TYPE_VAR_NSS"), around[1]]));
});

it("fails for a program without one, and leaves it as it is", () => {
  writeFileSync(program, "a program");
  const result = mark();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("::error::");
  expect(readFileSync(program, "utf8")).toBe("a program");
});
