import { layout, primitive } from "@/design-system/tokens";

export const quickChatLimit = 3;
export const directoryWidth = 360;
const width = (parseFloat(layout.reading) * 2) / 3;
const gap = parseFloat(primitive.space[3]);
const rail = parseFloat(primitive.size.touch) + gap;
const margins = 2 * parseFloat(primitive.space[4]);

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

export interface BotWindows {
  open: string[];
  minimized: string[];
  recent: string[];
}

export const emptyWindows: BotWindows = { open: [], minimized: [], recent: [] };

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
