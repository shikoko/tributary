import type { ReactNode } from "react";

/** The words on a button, tab, label or row of the preview, trimmed to their capitals so they sit in its middle. */
export function SceneText({ children }: { children: ReactNode }) {
  return <span className="theme-scene-text">{children}</span>;
}
