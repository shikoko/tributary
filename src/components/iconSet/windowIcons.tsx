// The window's own buttons (minimize, maximize, restore, close), drawn for the title bar on Windows and Linux.
import { Icon, type IconProps } from "./Icon";

/** A window with its title bar: an app that stays open. */
export const WindowIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.75" />
    <path d="M1.75 5.75h12.5M4 4.25h.01M5.75 4.25h.01" />
  </Icon>
);

/** The Windows title bar's buttons: thin lines on a 10×10 grid, like the system's own. */
function WindowGlyph({ children }: { children: React.ReactNode }) {
  return (
    <svg width={10} height={10} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1} aria-hidden="true" shapeRendering="crispEdges">
      {children}
    </svg>
  );
}
export const MinimizeGlyph = () => (
  <WindowGlyph>
    <path d="M0 5.5h10" />
  </WindowGlyph>
);
export const MaximizeGlyph = () => (
  <WindowGlyph>
    <rect x="0.5" y="0.5" width="9" height="9" />
  </WindowGlyph>
);
export const RestoreGlyph = () => (
  <WindowGlyph>
    <rect x="0.5" y="2.5" width="7" height="7" />
    <path d="M2.5 2.5V0.5h7v7h-2" />
  </WindowGlyph>
);
export const CloseGlyph = () => (
  <svg width={10} height={10} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1} aria-hidden="true">
    <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />
  </svg>
);
