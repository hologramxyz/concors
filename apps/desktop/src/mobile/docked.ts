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

/** A header's controls and the gap under them: the least a status bar must be for them to fit in it. */
const HEADER_ROW = 68;

/**
 * Whether the header's controls sit in the status bar's strip, beside the clock. An unfolded phone
 * held upright has a strip that tall with the clock in its corner; a phone's is shorter and has the
 * camera in the middle, and a tablet's is shorter still.
 */
export function headerSharesStatusBar(width: number, safeTop: number): boolean {
  return width >= MIN_WIDTH && safeTop >= HEADER_ROW;
}

/** How long after a turn or a fold the window may still be changing size. */
const SETTLE_MS = 250;

/**
 * The window's size once settled. The keyboard shortens the window without the screen having
 * changed, so typing must not fold the panes away: once the window has settled at a width, the
 * height is the tallest seen there. A turn or a fold changes the width and passes through sizes it
 * does not keep, so until it settles the window is taken as it is.
 */
function useSettledWindow() {
  const [size, setSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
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
      setSize((size) =>
        size.width === seen.width && size.height === seen.height ? size : { ...seen },
      );
    };
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      window.clearTimeout(settling);
    };
  }, []);
  return size;
}

/** The window's docked sidebar width, which the keyboard never changes. */
export function useDockedSidebarWidth() {
  const { width, height } = useSettledWindow();
  return dockedSidebarWidth(width, height);
}

/** An unfolded phone on its side is under this tall; the smallest tablet on its side is over it. */
const SHORT_HEIGHT = 700;

/**
 * Whether the screen is too short to give the tabs a row of their own above panes side by side.
 * A tablet has the height, and keeps the strip under its header.
 */
export function shortScreen(height: number): boolean {
  return height < SHORT_HEIGHT;
}

/** Whether the window is a short screen, which the keyboard never changes. */
export function useShortScreen() {
  return shortScreen(useSettledWindow().height);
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

export interface ShownPane {
  id: string;
  chat: boolean;
}
export interface PaneRow {
  shown: string[];
  selected?: string | undefined;
  /** Panes the person put on a side themselves. A terminal among them keeps its side. */
  placed?: string[] | undefined;
}

/**
 * Which of the project's panes show side by side, left to right, given the row before. Every side
 * holds a chat while the project has one to put there: a terminal shows only when it is the
 * selected pane or the chats have run out. Selecting a pane that is not shown puts it where the
 * last selected one was and leaves the others in place, so picking a tab never reshuffles the
 * screen. A row that gains a side is in tab order, unless the person placed a pane in it: then the
 * sides are theirs.
 */
export function shownPanes(
  panes: ShownPane[],
  selected: string | undefined,
  previous: PaneRow,
  columns: number,
): string[] {
  const count = Math.min(columns, panes.length);
  const chat = new Map(panes.map((pane) => [pane.id, pane.chat]));
  // A closed pane leaves its side open for the next one rather than pulling the others across,
  // unless the row has to shrink: then the ones left close up in the order they were in.
  const kept = previous.shown.map((id) => (chat.has(id) ? id : undefined));
  const left = kept.filter((id) => id !== undefined);
  const sides = kept.length > count ? left.slice(0, count) : kept;
  while (sides.length < count) sides.push(undefined);
  // A row with a side to add (a phone unfolding) or nothing carried over (the first one, another
  // project) is laid out again.
  const placed = new Set(previous.placed);
  const fresh =
    left.length === 0 || (previous.shown.length < count && !left.some((id) => placed.has(id)));
  if (selected !== undefined && chat.has(selected) && !sides.includes(selected)) {
    const open = sides.indexOf(undefined);
    const last = previous.selected === undefined ? -1 : sides.indexOf(previous.selected);
    // With no last side to take (the phone was folded meanwhile), one the person filled stays.
    const free = sides.findLastIndex((id) => id === undefined || !placed.has(id));
    sides[open >= 0 ? open : last >= 0 ? last : free >= 0 ? free : count - 1] = selected;
  }
  const next = (wanted: boolean) =>
    panes.find((pane) => pane.chat === wanted && !sides.includes(pane.id))?.id;
  for (const [index, id] of sides.entries()) {
    if (id === undefined) sides[index] = next(true) ?? next(false);
    else if (id !== selected && !chat.get(id) && !placed.has(id)) sides[index] = next(true) ?? id;
  }
  const shown = sides.filter((id) => id !== undefined);
  if (fresh) {
    const order = new Map(panes.map((pane, index) => [pane.id, index]));
    shown.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  }
  return shown;
}

/**
 * The row once the person puts a pane on a side: it takes that side, and the pane it replaces there
 * takes the side it came from when it was showing on another, so the two swap and both stay. Null when the pane is
 * already there or there is no such side.
 */
export function placePane(row: PaneRow, id: string, side: number): PaneRow | null {
  if (side < 0 || side >= row.shown.length || row.shown[side] === id) return null;
  const from = row.shown.indexOf(id);
  const shown = row.shown.map((item, index) =>
    index === side ? id : index === from ? (row.shown[side] ?? item) : item,
  );
  return {
    shown,
    selected: id,
    // The pane it swapped with was put on its side by the same gesture.
    placed: [
      ...(row.placed ?? []).filter((item) => item !== id && shown.includes(item)),
      ...(from >= 0 ? [row.shown[side]].filter((item) => item !== undefined) : []),
      id,
    ].filter((item, index, all) => all.indexOf(item) === index),
  };
}

/** What each side of a row is called, left to right; none for a single pane. */
export function sideNames(count: number): string[] {
  if (count < 2) return [];
  if (count === 2) return ["left", "right"];
  if (count === 3) return ["left", "middle", "right"];
  return Array.from({ length: count }, (_, index) => `side ${index + 1}`);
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
