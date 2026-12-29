import { useSyncExternalStore } from "react";

/**
 * Which chats have their Changes panel open. The panel is drawn by the chat, and opened from places
 * that are not in it (the pane's header, the phone's tab strip, the file tree), so the choice lives
 * here, by chat. It is not saved: a chat opens without the panel.
 */
const open = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setChangesOpen(sessionId: string, value: boolean) {
  if (open.has(sessionId) === value) return;
  if (value) open.add(sessionId);
  else open.delete(sessionId);
  for (const listener of listeners) listener();
}

export function toggleChanges(sessionId: string) {
  setChangesOpen(sessionId, !open.has(sessionId));
}

export function useChangesOpen(sessionId: string | null | undefined) {
  return useSyncExternalStore(subscribe, () => !!sessionId && open.has(sessionId));
}
