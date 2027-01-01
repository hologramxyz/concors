import { useSyncExternalStore } from "react";

/**
 * Where the bots sit on the desktop and how their chats open: along the top right, each chat in a
 * full-height sidebar, or in the bottom-right corner, their chats floating beside it. One
 * preference for the whole app, kept on this device. A phone has its own place for them.
 */
export const BOT_PLACEMENTS = ["top", "float"] as const;
export type BotPlacement = (typeof BOT_PLACEMENTS)[number];
export const BOT_PLACEMENT_KEY = "concors.bot-placement";
export const BOT_PINS_KEY = "concors.bot-pins";
/** The bots shown along the top right; the rest are one "+N" after them. */
export const pinLimit = 3;

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === BOT_PLACEMENT_KEY || event.key === BOT_PINS_KEY || event.key === null)
      listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage is unavailable: the choice is not kept, and nothing else depends on it.
  }
  for (const listener of listeners) listener();
}

export function parsePlacement(stored: string | null): BotPlacement {
  return BOT_PLACEMENTS.find((placement) => placement === stored) ?? "top";
}

export function useBotPlacement() {
  const placement = parsePlacement(useSyncExternalStore(subscribe, () => read(BOT_PLACEMENT_KEY)));
  return { placement, setPlacement: (next: BotPlacement) => write(BOT_PLACEMENT_KEY, next) };
}

/** The keys the person pinned, or null while they have never chosen. */
export function parsePins(stored: string | null): string[] | null {
  if (stored === null) return null;
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value)
      ? value.filter((key): key is string => typeof key === "string")
      : null;
  } catch {
    return null;
  }
}

// What is saved for a bot the person unpinned: the list it is in is one they have chosen for.
const off = (key: string) => "!" + key;

/**
 * The bots along the top right, of `keys` in the Bots list's order: the ones pinned that are still
 * there, at most `pinLimit`. In a list the person has neither pinned nor unpinned a bot of (another
 * team's, say), the first of the list.
 */
export function pinnedKeys(keys: string[], chosen: string[] | null) {
  const decided = chosen?.some((saved) => keys.some((key) => saved === key || saved === off(key)));
  return (decided ? keys.filter((key) => chosen?.includes(key)) : keys).slice(0, pinLimit);
}

/** `key` pinned or unpinned among `pinned`. A fourth pin is refused: one comes off first. */
export function togglePin(pinned: string[], key: string) {
  if (pinned.includes(key)) return pinned.filter((item) => item !== key);
  return pinned.length < pinLimit ? [...pinned, key] : pinned;
}

/**
 * What is saved once `key` is pinned or unpinned among the bots `keys` of the list on screen. The
 * other faces stay where they were: the ones shown by default are now pinned. Pins of bots that
 * list does not show (another team's, or the one whose chat fills the page) are kept.
 */
export function pinsAfter(chosen: string[] | null, keys: string[], key: string) {
  const before = pinnedKeys(keys, chosen);
  const after = togglePin(before, key);
  return [
    ...after,
    ...before.filter((pinned) => !after.includes(pinned)).map(off),
    ...(chosen ?? []).filter(
      (saved) => !before.includes(saved) && saved !== key && saved !== off(key),
    ),
  ];
}

export function useBotPins() {
  const chosen = parsePins(useSyncExternalStore(subscribe, () => read(BOT_PINS_KEY)));
  return { chosen, setPins: (next: string[]) => write(BOT_PINS_KEY, JSON.stringify(next)) };
}

/** The sidebar's width, and the least the page keeps beside it before the sidebar covers it. */
export const sidebarWidth = 512;
export const pageMin = 560;
/** Whether a page `pane` wide has room beside the sidebar, or is covered by it. */
export function sidebarDocks(pane: number) {
  return pane - sidebarWidth >= pageMin;
}
