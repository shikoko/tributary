// Themes to share, in files of their own (src-tauri/src/theme_files.rs).
import { listen } from "@tauri-apps/api/event";
import { invoke } from "./invoke";

/** Save a theme's text to a .tributary-theme file the user chose. */
export function saveThemeFile(file: string, text: string): Promise<void> {
  return invoke("save_theme_file", { file, text });
}

/** Read the text of a theme's file. */
export function readThemeFile(file: string): Promise<string> {
  return invoke("read_theme_file", { file });
}

/** The theme files Tributary was asked to open (double-clicked, say) since the last time this was asked. */
export function themesToOpen(): Promise<string[]> {
  return invoke("themes_to_open");
}

/** Calls `handler` when there are more of them. */
export function onThemesToOpen(handler: () => void): Promise<() => void> {
  return listen("open-theme", () => handler());
}
