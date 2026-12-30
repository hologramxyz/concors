import { layout, primitive, semantic } from "@/design-system/tokens";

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
const gap = parseFloat(primitive.space[3]);
const margin = parseFloat(primitive.space[4]);
// The glass's rim: a circle's fixed size includes it, the rail's own height adds it.
const rim = parseFloat(String(semantic["glass-rim-width"].light));
/** The launcher's rail: as wide as the circle it is with one bot. */
export const railWidth = parseFloat(primitive.size.touch);

/** What each bot after the first adds to the rail, up to the count that stands for the rest. */
function railSteps(bots: number) {
  const step = parseFloat(primitive.size.control) - parseFloat(primitive.space[2]);
  return Math.max(0, Math.min(bots - 1, clusterLimit)) * step;
}

/** How tall the rail is with this many bots in it: the circle, or the stack inside its glass rim. */
export function railHeight(bots: number) {
  return railWidth + railSteps(bots) + (bots > 1 ? 2 * rim : 0);
}

// Reserve the full stack even when a face moves into a chat. Opening a chat
// should never move the page underneath it, including in a narrow split.
export function railClearance(bots: number) {
  return 2 * margin + railWidth + railSteps(bots);
}

/**
 * How far the row of floating chats stays from the dock's foot, less the margin its chats have
 * under them: above the page's input, and above the rail by the gap.
 */
export function rowBottom(clearance: { page: number; rail: number }, rail: number) {
  return Math.max(clearance.page, clearance.rail + rail + gap);
}

/**
 * How far the row of floating chats stays from the pane's right edge: the margin, as the rail under
 * it does, so their right edges line up; while the Bots panel is open in the rail's place, the row
 * is beside it, past the gap. Nothing in the row passes it.
 */
export function rowRight(panelOpen: boolean) {
  return margin + (panelOpen ? directoryWidth + gap : 0);
}

/** The row's width in a pane this wide: from the pane's left margin to its right edge. */
export function rowWidth(pane: number, panelOpen: boolean) {
  return Math.max(0, pane - margin - rowRight(panelOpen));
}

/**
 * How far the row's chats go past its left edge, at rest: what does not fit. Below 0 they all fit,
 * with that much room to spare.
 */
export function rowPast(widths: number[], row: number) {
  return rowLayout(widths, row).total - row;
}

/** How long the fade over the row's left edge is once enough goes on past it. */
export const rowFade = parseFloat(primitive.size["edge-fade-large"]);
// What chats that nearly fit may take of the row's left margin: half of it.
const spare = margin / 2;

/**
 * No chat rests cut a few pixels past the row's left edge, where the fade is too short to read as
 * the row going on. For chats going `over` it: `whole`, they are all there, over the margin if they
 * need a little of it, so the row goes to the pane's own edge and cuts nothing, their shadow
 * included; or `push`, how far they move left for the oldest to clear the edge by the fade.
 */
export function rowRest(over: number) {
  if (over <= spare) return { whole: true, push: 0 };
  return { whole: false, push: Math.max(0, rowFade - over) };
}

/** Where a scroll that leaves the row's chats `past` its left edge ends: whole, or clear of it. */
export function rowStop(past: number) {
  // Under a pixel is rounding, which the fade ignores too.
  if (past <= 1 || past >= rowFade - 1) return past;
  return past < rowFade / 2 ? 0 : rowFade;
}

/** Whether a point is in the gap between two chats of the row, over the height both have. */
export function inGap(
  point: { x: number; y: number },
  boxes: { left: number; right: number; top: number; bottom: number }[],
) {
  const row = [...boxes].sort((a, b) => a.left - b.left);
  return row.some((box, i) => {
    const next = row[i + 1];
    return (
      !!next &&
      point.x >= box.right &&
      point.x <= next.left &&
      point.y >= Math.max(box.top, next.top) &&
      point.y <= Math.min(box.bottom, next.bottom)
    );
  });
}

// The parent is the workspace pane, which can resize independently of the app window. Too narrow
// for one chat at its minimum with the rail's width to spare, the dock is as it always was there: one surface at a
// time, a chat in the rail's place with its way back to the list.
export function dockLayout(pane: number) {
  const narrow = rowWidth(pane, false) - railWidth - gap < floatMin.width;
  return { narrow, capacity: narrow ? 1 : Infinity };
}

/**
 * The row of floating chats, oldest first, `widths` across with the gap between, in a row `row`
 * wide. They sit against its right end while they fit; past that the row scrolls, by exactly what
 * does not fit, and rests at its right end with the newest above the rail. `lefts` is where each
 * starts, from the row's left edge, at rest.
 */
export function rowLayout(widths: number[], row: number) {
  const total =
    widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1);
  const range = Math.max(0, total - row);
  let left = row - total;
  const lefts = widths.map((width) => {
    const at = left;
    left += width + gap;
    return at;
  });
  return { lefts, range, total };
}

// The directory is a popover over the page, and may cover part of it while it is open, so it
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
  recent: string[];
}

export const emptyWindows: BotWindows = { open: [], minimized: [], recent: [] };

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
  // Closing releases the chat view. Its shortcut stays within reach even
  // when the bot has no unread messages and would fall out of the top three.
  const recent =
    action === "open" || action === "close"
      ? [key, ...without(state.recent)].slice(0, quickChatLimit)
      : state.recent;
  if (action === "open") open.push(key);
  if (action === "minimize") minimized.unshift(key);
  return fitWindows({ open, minimized: minimized.slice(0, quickChatLimit), recent }, capacity);
}

/**
 * The floating chats put back as `chat` collapses from its full page, as they were when `row.chat`
 * expanded (`chat` may be another bot, which the full page switched to): in their order, `chat` in
 * the place of the one that expanded.
 */
export function restoreRow(
  row: { open: string[]; minimized: string[]; chat: string },
  chat: string,
  capacity: number,
): BotWindows {
  const open = row.open.includes(row.chat) ? row.open : [...row.open, row.chat];
  const placed = open.flatMap((key) => (key === row.chat ? [chat] : key === chat ? [] : [key]));
  // Too many to show (a narrow pane shows one): the one collapsing is among those shown.
  const shown = placed.length > capacity ? [...placed.filter((key) => key !== chat), chat] : placed;
  return fitWindows(
    {
      open: shown,
      minimized: row.minimized.filter((key) => !placed.includes(key)),
      recent: [],
    },
    capacity,
  );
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
