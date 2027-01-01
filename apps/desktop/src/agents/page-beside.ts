import { createContext, useSyncExternalStore } from "react";
import type { PageToOpen } from "@/files/context";

/**
 * The page open beside each chat. A page an agent made opens in a panel of the chat it was sent in,
 * as Changes does, so the other chats of a split keep their place and size. The reply asks for it
 * and the chat draws it, so the choice lives here, by chat. It is not saved: a chat opens without
 * the panel, and the page is held whole in memory until it is closed, as a page tab's is.
 */
const open = new Map<string, PageToOpen>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setPageBeside(sessionId: string, page: PageToOpen | null) {
  if ((open.get(sessionId) ?? null) === page) return;
  if (page) open.set(sessionId, page);
  else open.delete(sessionId);
  for (const listener of listeners) listener();
}

export function usePageBeside(sessionId: string | null | undefined) {
  return useSyncExternalStore(subscribe, () => (sessionId && open.get(sessionId)) || null);
}

/** Set by a chat that can show a page beside itself: the page it shows, and how to show one. */
export const PageBesideContext = createContext<{
  shown: string | null;
  open: (page: PageToOpen) => void;
} | null>(null);
