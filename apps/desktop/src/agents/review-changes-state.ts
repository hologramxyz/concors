import { useContext, useSyncExternalStore } from "react";
import { SESSION_CHANGES_CAPABILITY } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { closeArtifactBeside, onArtifactOpening } from "./artifact-beside";

/**
 * Which chats have their Review changes pane open. The button sits in the pane's header and the
 * pane beside the chat, two components apart, and Overview can open it too; a tiny shared store
 * keeps them in step without threading state through the layout. Per window, never saved.
 */
const open = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

export function setReviewOpen(sessionId: string, value: boolean): void {
  // One panel beside a chat at a time.
  if (value) closeArtifactBeside(sessionId);
  if (open.has(sessionId) === value) return;
  if (value) open.add(sessionId);
  else open.delete(sessionId);
  notify();
}

export function useReviewOpen(sessionId: string | undefined): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => !!sessionId && open.has(sessionId),
  );
}

/** Whether the connected machine tracks each chat's changes. */
export function useTracksChanges(): boolean {
  const connection = useContext(TerminalConnectionContext);
  return (
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SESSION_CHANGES_CAPABILITY)
  );
}

// An artifact opening beside a chat takes the place of its Review changes.
onArtifactOpening((sessionId) => setReviewOpen(sessionId, false));
