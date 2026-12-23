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

/** A column narrower than a phone has no room for a chat. */
const MIN_COLUMN = 320;

/**
 * How many panes fit side by side in what the docked sidebar leaves: one when it is not docked, so
 * a folded phone keeps its one pane, and one on an unfolded phone upright, where two would each be
 * narrower than a phone.
 */
export function paneColumnCount(width: number, sidebar: number | null): number {
  if (sidebar === null) return 1;
  return Math.max(1, Math.floor((width - sidebar) / MIN_COLUMN));
}

/**
 * Where the row of shown panes starts in the project's panes. It stays where it was while the
 * selected pane is in it, and otherwise moves just far enough to show that pane, so picking a tab
 * never reshuffles the panes already on screen more than it must.
 */
export function paneWindowStart(total: number, selected: number, first: number, columns: number) {
  const last = Math.max(0, total - columns);
  const start = Math.min(Math.max(0, first), last);
  if (selected < 0) return start;
  if (selected < start) return selected;
  if (selected >= start + columns) return Math.min(selected - columns + 1, last);
  return start;
}

/** The window's pane column count, which the keyboard never changes: it only shortens the window. */
export function usePaneColumns(sidebar: number | null) {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  return paneColumnCount(width, sidebar);
}
