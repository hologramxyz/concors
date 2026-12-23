import { layout, primitive } from "@/design-system/tokens";

export const quickChatLimit = 3;
// Faces in the launcher's stack; the bots that do not fit are one "+N" circle after them.
export const clusterLimit = 3;
// A phone's header row holds the menu, the project switcher, the launcher and Files (118 with
// their gaps). Overlapping a third, three faces and the count make a 104 launcher, which needs a
// row of about 360 for the switcher to keep its room; narrower (an iPhone mini's or SE's row is
// 351) the stack shows two. A 390pt iPhone's row is 366 and keeps three.
export const narrowHeaderRow = 360;

export function clusterLimitFor(compact: boolean, row: number) {
  return compact && row > 0 && row < narrowHeaderRow ? 2 : clusterLimit;
}
export const directoryWidth = 360;
// Half the reading width, so a floating chat leaves most of the page behind it readable.
const width = parseFloat(layout.reading) / 2;
const gap = parseFloat(primitive.space[3]);
const rail = parseFloat(primitive.size.touch) + gap;
const margins = 2 * parseFloat(primitive.space[4]);

// The parent is the workspace pane, which can resize independently of the app window.
export function dockLayout(panel: number) {
  const available = panel - margins - rail;
  return {
    capacity: available >= width * 2 + gap ? 2 : 1,
    // The directory opens above the launcher, so it takes the launcher's column, not a new one.
    withDirectory: panel - margins >= width + gap + directoryWidth,
    withRail: available >= width,
  };
}

// The directory is a popover over the page, and may cover the composer while it is open, so it
// gives way to any press outside it and to Escape (unless something inside already used the key).
export type DirectoryEvent =
  { type: "pointerdown"; inside: boolean } | { type: "keydown"; key: string; handled: boolean };

export function dismissesDirectory(event: DirectoryEvent) {
  return event.type === "pointerdown" ? !event.inside : event.key === "Escape" && !event.handled;
}

// The launcher is the first faces of the Bots panel's list, in the list's order (whoever needs the
// person, then unread, then starred, then most recent), so the stack never disagrees with it.
export function clusterFaces<T>(entries: T[], limit = clusterLimit): T[] {
  return entries.slice(0, limit);
}

export interface BotWindows {
  open: string[];
  minimized: string[];
  closed: string[];
}

export const emptyWindows: BotWindows = { open: [], minimized: [], closed: [] };

// Oldest window first, most recently minimized first. Keep mounted chat
// histories bounded even when someone works through a long directory.
export function fitWindows(state: BotWindows, capacity: number): BotWindows {
  if (state.open.length <= capacity) return state;
  return {
    ...state,
    open: state.open.slice(-capacity),
    minimized: [...state.open.slice(0, -capacity).reverse(), ...state.minimized].slice(
      0,
      quickChatLimit,
    ),
  };
}

export function changeWindow(
  state: BotWindows,
  key: string,
  action: "open" | "minimize" | "close",
  capacity: number,
): BotWindows {
  const without = (keys: string[]) => keys.filter((item) => item !== key);
  const open = without(state.open);
  const minimized = without(state.minimized);
  const closed = without(state.closed);
  if (action === "open") open.push(key);
  if (action === "minimize") minimized.unshift(key);
  if (action === "close") closed.push(key);
  return fitWindows({ open, minimized: minimized.slice(0, quickChatLimit), closed }, capacity);
}

// A floating chat the person has moved or resized: where it is in the workspace pane, from the
// pane's top-left corner. Kept for the session (until the app quits); a double-click on its header
// puts it back in its corner at its own size.
export interface Placement {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Edges a resize pulls: any one side, or a corner's two. */
export type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

// Small enough to sit beside a page, big enough for a few bubbles over the composer.
export const floatMin = { width: 320, height: 360 } as const;
// The margin a floating chat keeps from the pane's edges, as it does in its corner, and the page
// header it never covers.
const floatMargin = parseFloat(primitive.space[4]);
const floatTop = parseFloat(layout.header);

/** Where a floating chat may be in a pane of this size: inside its margins, under its header. */
export function floatBounds(pane: { width: number; height: number }) {
  const left = floatMargin;
  const top = floatTop + floatMargin;
  return {
    left,
    top,
    right: Math.max(left, pane.width - floatMargin),
    bottom: Math.max(top, pane.height - floatMargin),
  };
}

type Bounds = ReturnType<typeof floatBounds>;

const between = (value: number, least: number, most: number) =>
  Math.min(Math.max(value, least), Math.max(least, most));

/**
 * `placement` inside `bounds`: no larger than they are (down to the minimum, or smaller only when
 * the pane itself is), then moved in until it is all inside.
 */
export function clampPlacement(placement: Placement, bounds: Bounds): Placement {
  const room = { width: bounds.right - bounds.left, height: bounds.bottom - bounds.top };
  const width = Math.min(room.width, Math.max(floatMin.width, placement.width));
  const height = Math.min(room.height, Math.max(floatMin.height, placement.height));
  return {
    width,
    height,
    left: between(placement.left, bounds.left, bounds.right - width),
    top: between(placement.top, bounds.top, bounds.bottom - height),
  };
}

/** `start` moved by the pointer's travel, kept inside `bounds`. */
export function movePlacement(start: Placement, dx: number, dy: number, bounds: Bounds) {
  return clampPlacement({ ...start, left: start.left + dx, top: start.top + dy }, bounds);
}

/**
 * `start` resized by pulling `edge` by the pointer's travel. The opposite edges stay put; each
 * side stops at the minimum size and at the bounds.
 */
export function resizePlacement(
  start: Placement,
  edge: Edge,
  dx: number,
  dy: number,
  bounds: Bounds,
): Placement {
  let { left, top } = start;
  let right = start.left + start.width;
  let bottom = start.top + start.height;
  if (edge.includes("w")) left = between(left + dx, bounds.left, right - floatMin.width);
  if (edge.includes("e")) right = between(right + dx, left + floatMin.width, bounds.right);
  if (edge.includes("n")) top = between(top + dy, bounds.top, bottom - floatMin.height);
  if (edge.includes("s")) bottom = between(bottom + dy, top + floatMin.height, bounds.bottom);
  return clampPlacement({ left, top, width: right - left, height: bottom - top }, bounds);
}
