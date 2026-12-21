import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * For a panel that animates open and closed: whether to render it, and whether it's on its
 * way out (kept on screen for `ms` after `open` turns false, with what it last showed).
 */
export function usePresence(open: boolean, content: ReactNode, ms = 160): { shown: boolean; closing: boolean; content: ReactNode } {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const last = useRef<ReactNode>(null);
  if (open) last.current = content;
  // Closing starts in the render where `open` turns false: setting it in an effect left one
  // render without the panel, which took it off the screen for a moment before it slid out.
  if (open !== wasOpen) {
    setWasOpen(open);
    setClosing(!open);
  }

  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setClosing(false), ms);
    return () => clearTimeout(timer);
  }, [closing, ms]);

  // Reduced motion: no animation, so nothing to wait for.
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const leaving = closing && !open && !still;
  return { shown: open || leaving, closing: leaving, content: open ? content : last.current };
}
