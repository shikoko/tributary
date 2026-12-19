// The settings a Build job gives Tauri on top of src-tauri/tauri.conf.json, as JSON:
//
//     node .github/scripts/tauri-config.mjs
//
// from the job's environment: the version it builds (VERSION); with the signing key
// (TAURI_SIGNING_PRIVATE_KEY), the files automatic updates need; on Windows, the terms of use
// for the installer's licence page (TERMS_RTF) and the uninstall window installed with the
// app (UNINSTALLER, as a path from src-tauri). The Windows program and the installers made
// around it are built in different jobs (build.yml), from the same settings. Tested by
// tauri-config.test.mjs.
import { fileURLToPath } from "node:url";

export function tauriConfig(env) {
  if (!env.VERSION) throw new Error("VERSION isn't set.");
  const config = { version: env.VERSION, bundle: {} };
  if (env.TAURI_SIGNING_PRIVATE_KEY) config.bundle.createUpdaterArtifacts = true;
  if (env.TERMS_RTF) config.bundle.licenseFile = env.TERMS_RTF;
  // Added to tauri.conf.json's resources (Tauri merges the two).
  if (env.UNINSTALLER) config.bundle.resources = { [env.UNINSTALLER]: "tributary-uninstall.exe" };
  return config;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(tauriConfig(process.env)));
}
