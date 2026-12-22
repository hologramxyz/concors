import { layout, primitive } from "@/design-system/tokens";

export const quickChatLimit = 3;
export const directoryWidth = 360;
// Half the reading width, so a floating chat leaves most of the page behind it readable.
const width = parseFloat(layout.reading) / 2;
const gap = parseFloat(primitive.space[3]);
const rail = parseFloat(primitive.size.touch) + gap;
const margins = 2 * parseFloat(primitive.space[4]);
const edge = parseFloat(primitive.space[4]);
const header = parseFloat(layout.header);
// The directory's header and three bots: any shorter and it is better to cover the composer.
const fewest = 4 * parseFloat(primitive.size.touch);

// The parent is the workspace pane, which can resize independently of the app window.
export function dockLayout(panel: number) {
  const available = panel - margins - rail;
  return {
    capacity: available >= width * 2 + gap ? 2 : 1,
    withDirectory: available >= width + gap + directoryWidth,
    withRail: available >= width,
    directoryRail: available >= directoryWidth,
  };
}

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

// The directory opens beside the launcher, which is where a conversation's composer ends, so it
// would hide Send, Stop and an approval's buttons. Lift its bottom edge above every composer it
// overlaps (the launcher stays where it is), unless that leaves too little room for the list.
// `bottom` is measured up from the panel's bottom edge; `height` is the most the list may take.
export function directoryClearance(
  panel: Pick<Box, "top" | "bottom">,
  directory: Pick<Box, "left" | "right">,
  composers: Box[],
): { bottom: number; height?: number } {
  const under = composers.filter(
    (box) => box.bottom > box.top && box.left < directory.right && box.right > directory.left,
  );
  if (!under.length) return { bottom: edge };
  const bottom = panel.bottom - Math.min(...under.map((box) => box.top)) + edge;
  const height = panel.bottom - panel.top - header - bottom;
  return height >= fewest ? { bottom, height } : { bottom: edge };
}

export interface BotWindows {
  open: string[];
  minimized: string[];
  closed: string[];
}

export const emptyWindows: BotWindows = { open: [], minimized: [], closed: [] };

// Oldest window first, most recently minimized shortcut first. Keep mounted chat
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
