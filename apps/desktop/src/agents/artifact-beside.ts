import { useSyncExternalStore } from "react";
import { isPagePath, type ArtifactOrigin, type WorkspaceProject } from "@concors/protocol";

/*
 * Which chats have one of their artifacts open beside them (a page or table they wrote), as
 * Review changes and a sub-agent's details open there. Artifacts and the chat's own card open it,
 * two components apart, so a tiny shared store keeps them in step. Per window, never saved.
 */

export interface ArtifactBeside {
  projectId: string;
  path: string;
}

const open = new Map<string, ArtifactBeside>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
const closers = new Set<(sessionId: string) => void>();

export function openArtifactBeside(sessionId: string, artifact: ArtifactBeside): void {
  for (const close of closers) close(sessionId);
  open.set(sessionId, artifact);
  notify();
}

export function closeArtifactBeside(sessionId: string): void {
  if (!open.delete(sessionId)) return;
  notify();
}

/** Other panels beside a chat close when an artifact opens there (one panel at a time). */
export function onArtifactOpening(close: (sessionId: string) => void): () => void {
  closers.add(close);
  return () => closers.delete(close);
}

export function useArtifactBeside(sessionId: string | undefined): ArtifactBeside | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (sessionId ? (open.get(sessionId) ?? null) : null),
  );
}

/** The files a chat made that count as artifacts: pages, and anything pinned. */
export function chatArtifacts(
  origins: readonly ArtifactOrigin[],
  sessionId: string,
  project: Pick<WorkspaceProject, "id" | "pins"> | undefined,
): ArtifactOrigin[] {
  const pinned = new Set(
    (project?.pins ?? []).flatMap((pin) => (pin.kind === "file" ? [pin.path] : [])),
  );
  return origins.filter(
    (origin) =>
      origin.sessionId === sessionId &&
      origin.projectId === project?.id &&
      (isPagePath(origin.path) || pinned.has(origin.path)),
  );
}
