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

/**
 * The window's docked sidebar width. The keyboard shortens the window without the screen having
 * changed, so the height is the tallest seen at this width: typing must not fold the panes away.
 */
export function useDockedSidebarWidth() {
  const [width, setWidth] = useState(() =>
    dockedSidebarWidth(window.innerWidth, window.innerHeight),
  );
  useEffect(() => {
    const tallest = { width: window.innerWidth, height: window.innerHeight };
    const resize = () => {
      if (tallest.width !== window.innerWidth) tallest.height = 0;
      tallest.width = window.innerWidth;
      tallest.height = Math.max(tallest.height, window.innerHeight);
      setWidth(dockedSidebarWidth(tallest.width, tallest.height));
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  return width;
}
