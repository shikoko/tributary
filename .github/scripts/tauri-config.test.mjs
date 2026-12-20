import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { tauriConfig } from "./tauri-config.mjs";

describe("Tauri's settings for a build", () => {
  it("have the version", () => {
    expect(tauriConfig({ VERSION: "0.26.0-beta.3" })).toEqual({ version: "0.26.0-beta.3", bundle: {} });
  });

  it("make the files for automatic updates when there's a signing key", () => {
    expect(tauriConfig({ VERSION: "0.26.0", TAURI_SIGNING_PRIVATE_KEY: "key" }).bundle).toEqual({ createUpdaterArtifacts: true });
    expect(tauriConfig({ VERSION: "0.26.0", TAURI_SIGNING_PRIVATE_KEY: "" }).bundle).toEqual({});
  });

  it("put the terms of use and the uninstall window in the Windows installers", () => {
    const config = tauriConfig({
      VERSION: "0.26.0",
      TERMS_RTF: "D:\\a\\tributary\\tributary/src-tauri/target/TERMS.rtf",
      UNINSTALLER: "target/uninstall/tributary-uninstall.exe",
    });
    expect(config.bundle).toEqual({
      licenseFile: "D:\\a\\tributary\\tributary/src-tauri/target/TERMS.rtf",
      resources: { "target/uninstall/tributary-uninstall.exe": "tributary-uninstall.exe" },
    });
  });

  it("need a version", () => {
    expect(() => tauriConfig({})).toThrow("VERSION isn't set.");
  });

  it("are printed as JSON", () => {
    const script = fileURLToPath(new URL("./tauri-config.mjs", import.meta.url));
    const out = execFileSync(process.execPath, [script], {
      env: { PATH: process.env.PATH, VERSION: "0.26.0", UNINSTALLER: "target/uninstall/tributary-uninstall.exe" },
      encoding: "utf8",
    });
    expect(JSON.parse(out)).toEqual({
      version: "0.26.0",
      bundle: { resources: { "target/uninstall/tributary-uninstall.exe": "tributary-uninstall.exe" } },
    });
  });
});
