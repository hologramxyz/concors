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

// A floating chat the person has resized. It stays in its corner by the launcher, so only its
// size is kept: for the session (until the app quits), and a double-click on its header puts it
// back to its own.
export interface FloatSize {
  width: number;
  height: number;
}

/** What a resize pulls: the edges away from the corner it is anchored in, or the corner between. */
export type Edge = "n" | "w" | "nw";

// Small enough to sit beside a page, big enough for a few bubbles over the composer.
export const floatMin = { width: 320, height: 360 } as const;
// The margin a floating chat keeps from the pane's edges, as it does in its corner, and the page
// header it never covers.
const floatMargin = parseFloat(primitive.space[4]);
const floatTop = parseFloat(layout.header);

/**
 * How large a chat anchored at `corner` (its bottom-right, on the page) may grow inside `pane`:
 * to the pane's left margin and to the margin under its header.
 */
export function floatRoom(
  corner: { right: number; bottom: number },
  pane: { left: number; top: number },
): FloatSize {
  return {
    width: Math.max(0, corner.right - pane.left - floatMargin),
    height: Math.max(0, corner.bottom - pane.top - floatTop - floatMargin),
  };
}

/** The tallest a chat in its corner can be in a pane this tall: from its margin to the header's. */
export function floatMaxHeight(pane: number) {
  return Math.max(0, pane - floatTop - 2 * floatMargin);
}

/** `size` inside `room`: at least the minimum, unless the room itself is smaller. */
export function clampSize(size: FloatSize, room: FloatSize): FloatSize {
  return {
    width: Math.min(room.width, Math.max(floatMin.width, size.width)),
    height: Math.min(room.height, Math.max(floatMin.height, size.height)),
  };
}

/** `start` resized by pulling `edge` by the pointer's travel: up and left make it larger. */
export function resizeSize(
  start: FloatSize,
  edge: Edge,
  dx: number,
  dy: number,
  room: FloatSize,
): FloatSize {
  return clampSize(
    {
      width: edge.includes("w") ? start.width - dx : start.width,
      height: edge.includes("n") ? start.height - dy : start.height,
    },
    room,
  );
}
