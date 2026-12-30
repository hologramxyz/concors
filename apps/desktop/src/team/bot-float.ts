import { useSyncExternalStore } from "react";

/**
 * Moving a bot chat between the floating dock and the full page, in both directions. The dock
 * remounts on every route change, so which chat it should float next, and the page "back" leads
 * to, live here rather than in it. Chats are named by their room (a personal bot's is its id).
 * This holds no conversation state: drafts and history stay where they were.
 */
const listeners = new Set<() => void>();
let floatable = "";
let pending: string | null = null;
// `page`: a page of its own is where the chat was opened from, so it goes back there, not to float.
// Without `go` it only says so: the chat opened on another machine, and Collapse cannot lead back.
let back: { room: string; go?: (() => void) | undefined; page?: boolean } | null = null;
// The floating chats as they were when one of them expanded, by the dock's keys, oldest first, for
// Collapse to put back: `chat` is the one that expanded, whose place the chat collapsing takes.
export interface FloatingRow {
  open: string[];
  minimized: string[];
  chat: string;
}
let parked: { room: string; row: FloatingRow } | null = null;

const emit = () => {
  for (const listener of listeners) listener();
};
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The rooms the dock can show floating on this page: none on a phone or without a dock. */
export function setFloatable(rooms: string[]) {
  const next = JSON.stringify([...rooms].sort());
  if (next === floatable) return;
  floatable = next;
  emit();
}

/**
 * Called as a floating chat opens full page, with the way back to the page it floated over and
 * the row of floating chats it leaves there.
 */
export function rememberWayBack(room: string, go: () => void, row?: FloatingRow) {
  back = { room, go };
  parked = row ? { room, row } : null;
  emit();
}

/** Called as a page (Manage bots) opens a full chat: Collapse leads back to that page, as it was. */
export function rememberPage(room: string, go?: () => void) {
  back = { room, go, page: true };
  parked = null;
  emit();
}

/** The full chat switched to another bot's: the way back now belongs to that one. */
export function passWayBack(from: string, to: string) {
  if (back?.room !== from || from === to) return;
  back = { ...back, room: to };
  if (parked?.room === from) parked = { room: to, row: parked.row };
  emit();
}

/** The full chat was left some other way: its way back no longer applies. */
export function forgetWayBack(room: string) {
  if (back?.room !== room) return;
  back = null;
  parked = null;
  emit();
}

const open = new Map<string, number>();
/**
 * Held while a full chat is on screen. Leaving it drops its way back, checked a moment later so
 * an immediate remount (StrictMode's, or a re-key) keeps it.
 */
export function holdWayBack(room: string) {
  open.set(room, (open.get(room) ?? 0) + 1);
  return () => {
    open.set(room, (open.get(room) ?? 1) - 1);
    setTimeout(() => {
      if (!open.get(room)) forgetWayBack(room);
    });
  };
}

/** Back to the page this chat was opened from, with the chat floating over it if it floated there. */
export function float(room: string) {
  const way = back?.room === room ? back : undefined;
  back = null;
  if (!way?.page) pending = room;
  emit();
  way?.go?.();
}

/** The row to put back as this chat floats again, once: none if it was left some other way. */
export function takeRow(room: string) {
  const row = parked?.room === room ? parked.row : undefined;
  parked = null;
  return row;
}

/** The dock takes the request once it has opened that chat. */
export function took(room: string) {
  if (pending !== room) return;
  pending = null;
  emit();
}

export const pendingFloat = () => pending;
// Only with a page to go back to: floating over its own full page would look like nothing happened.
export const canFloat = (room: string) =>
  back?.room === room && !!back.go && (JSON.parse(floatable || "[]") as string[]).includes(room);
export const useFloatRequest = () => useSyncExternalStore(subscribe, pendingFloat);
/** Whether this full chat was opened from a page (Manage bots), which its sidebar row then shows. */
export const fromPage = (room: string | undefined) => !!room && !!back?.page && back.room === room;
export const useFromPage = (room: string | undefined) =>
  useSyncExternalStore(subscribe, () => fromPage(room));
export const useCanFloat = (room: string) => useSyncExternalStore(subscribe, () => canFloat(room));
