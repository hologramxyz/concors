import { layout, primitive } from "@/design-system/tokens";

export const quickChatLimit = 3;
// Faces in the launcher's stack; the bots that do not fit are one "+N" circle after them.
export const clusterLimit = 3;
// A phone's header row holds the menu, the project switcher, the launcher and Files. Narrower than
// this (the row of an iPhone mini or SE is 351), three faces and the count would squeeze the
// switcher, so the stack shows two. A 390pt iPhone's row is 366 and keeps three.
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

// The launcher is the bots' own faces, front first: whoever needs the person, then unread, then
// chats put away most recently, then the directory's own order (starred, then recent). A chat
// already on screen needs no mark, so its attention does not put it in front: the front face is
// always the one the launcher's dot is about.
export function clusterFaces<T extends { key: string; needsYou: boolean; unread: boolean }>(
  entries: T[],
  minimized: string[],
  onScreen: string[] = [],
  limit = clusterLimit,
): T[] {
  const rank = (entry: T) => {
    const shown = onScreen.includes(entry.key);
    if (entry.needsYou && !shown) return 0;
    if (entry.unread && !shown) return 1;
    return minimized.includes(entry.key) ? 2 : 3;
  };
  return entries
    .map((entry, index) => ({ entry, index, rank: rank(entry), put: minimized.indexOf(entry.key) }))
    .sort((a, b) => a.rank - b.rank || (a.rank === 2 ? a.put - b.put : 0) || a.index - b.index)
    .slice(0, limit)
    .map(({ entry }) => entry);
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
