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
let back: { room: string; go: () => void } | null = null;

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

/** Called as a floating chat opens full page, with the way back to the page it floated over. */
export function rememberWayBack(room: string, go: () => void) {
  back = { room, go };
  emit();
}

/** The full chat switched to another bot's: the way back now belongs to that one. */
export function passWayBack(from: string, to: string) {
  if (back?.room !== from || from === to) return;
  back = { room: to, go: back.go };
  emit();
}

/** The full chat was left some other way: its way back no longer applies. */
export function forgetWayBack(room: string) {
  if (back?.room !== room) return;
  back = null;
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

/** Back to the page this chat was expanded from, with the chat floating over it. */
export function float(room: string) {
  const way = back?.room === room ? back.go : undefined;
  back = null;
  pending = room;
  emit();
  way?.();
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
  back?.room === room && (JSON.parse(floatable || "[]") as string[]).includes(room);
export const useFloatRequest = () => useSyncExternalStore(subscribe, pendingFloat);
export const useCanFloat = (room: string) => useSyncExternalStore(subscribe, () => canFloat(room));
