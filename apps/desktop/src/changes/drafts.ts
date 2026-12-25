import { useSyncExternalStore } from "react";
import type { DraftComment } from "./diff";

/**
 * Comments written on a chat's changes and not sent yet, by chat. They outlive the panel, so closing
 * it or looking at another scope loses nothing; they are not saved across a restart.
 */
const drafts = new Map<string, readonly DraftComment[]>();
const listeners = new Set<() => void>();
const NONE: readonly DraftComment[] = [];

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setDraftComments(sessionId: string, comments: readonly DraftComment[]) {
  if (comments.length) drafts.set(sessionId, comments);
  else drafts.delete(sessionId);
  for (const listener of listeners) listener();
}

export function useDraftComments(sessionId: string) {
  return useSyncExternalStore(subscribe, () => drafts.get(sessionId) ?? NONE);
}
