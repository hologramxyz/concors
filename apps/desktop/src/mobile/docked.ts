import { useEffect, useState } from "react";
import { resolveLayout } from "@/design-system/tokens";

/**
 * Whether the screen has room for the sidebar to stay beside the chat, and how wide it is then.
 * An unfolded phone and a tablet do, either way up; a phone on its side does not, since two panes
 * that short leave no room for the chat. This only decides; it never reads the window.
 */
const MIN_WIDTH = 640;
const MIN_HEIGHT = 600;

/**
 * The docked sidebar's width, or null for one pane. It is the desktop app's full width even on a
 * narrow unfolded screen: the compact one cuts project names short on rows built for a phone.
 */
export function dockedSidebarWidth(width: number, height: number): number | null {
  if (width < MIN_WIDTH || height < MIN_HEIGHT) return null;
  return parseInt(resolveLayout().sidebar, 10);
}

/** How long after a turn or a fold the window may still be changing size. */
const SETTLE_MS = 250;

/**
 * The window's docked sidebar width. The keyboard shortens the window without the screen having
 * changed, so typing must not fold the panes away: once the window has settled at a width, the
 * height is the tallest seen there. A turn or a fold changes the width and passes through sizes it
 * does not keep, so until it settles the window is taken as it is.
 */
export function useDockedSidebarWidth() {
  const [width, setWidth] = useState(() =>
    dockedSidebarWidth(window.innerWidth, window.innerHeight),
  );
  useEffect(() => {
    const seen = { width: window.innerWidth, height: window.innerHeight };
    let settling: number | undefined;
    const resize = () => {
      if (seen.width !== window.innerWidth || settling !== undefined) {
        window.clearTimeout(settling);
        settling = window.setTimeout(() => (settling = undefined), SETTLE_MS);
        seen.width = window.innerWidth;
        seen.height = window.innerHeight;
      } else seen.height = Math.max(seen.height, window.innerHeight);
      setWidth(dockedSidebarWidth(seen.width, seen.height));
    };
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      window.clearTimeout(settling);
    };
  }, []);
  return width;
}
