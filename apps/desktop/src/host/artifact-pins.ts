import { useCallback, useContext, useSyncExternalStore } from "react";
import {
  ARTIFACT_PINS_CAPABILITY,
  type ArtifactPin,
  type WorkspaceOperation,
  type WorkspaceProject,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { TerminalConnectionContext } from "@/terminal/connection-context";

/** A pin with the workspace that keeps it. */
export interface PinnedArtifact {
  project: WorkspaceProject;
  pin: ArtifactPin;
}

/** Every open workspace's pins, in the sidebar's workspace order, each workspace's newest first. */
export function pinnedArtifacts(workspace: Pick<WorkspaceSnapshot, "projects"> | null) {
  return (workspace?.projects ?? []).flatMap((project) =>
    (project.pins ?? []).map((pin): PinnedArtifact => ({ project, pin })),
  );
}

/** The pin for a workspace's file, if it is pinned. */
export function filePin(project: WorkspaceProject | undefined, path: string) {
  return project?.pins?.find((pin) => pin.kind === "file" && pin.path === path);
}

/** The pin for a preview's port, whichever workspace keeps it. */
export function previewPin(workspace: Pick<WorkspaceSnapshot, "projects"> | null, port: number) {
  return pinnedArtifacts(workspace).find(({ pin }) => pin.kind === "preview" && pin.port === port);
}

const noWorkspace = () => () => undefined;
/** The last snapshot each connection sent, so every read between two snapshots is the same one. */
const latest = new WeakMap<DaemonConnection, WorkspaceSnapshot>();

/**
 * The live workspace, for controls deep in a file or preview that pin it: pins sync through the
 * daemon, so a pin made on another device shows here as its snapshot arrives. It reads what the
 * connection last sent rather than `connection.workspace`, which is a fresh object on each read
 * while a selection is pending.
 */
function useLiveWorkspace(connection: DaemonConnection | null) {
  if (connection && !latest.has(connection) && connection.workspace)
    latest.set(connection, connection.workspace);
  // Subscribing replays the current snapshot at once, so the subscription must stay the same one
  // between renders, or each replay would render and subscribe again.
  const subscribe = useCallback(
    (changed: () => void) =>
      connection
        ? connection.subscribeWorkspace((snapshot) => {
            latest.set(connection, snapshot);
            changed();
          })
        : noWorkspace(),
    [connection],
  );
  return useSyncExternalStore(subscribe, () => (connection && latest.get(connection)) ?? null);
}

/**
 * Pinning and unpinning artifacts, sent straight to the daemon as workspace commands like any other
 * workspace edit, checked against the workspace's version. Daemons without "artifact-pins" have no
 * pins, and the controls that make them stay hidden.
 */
export function useArtifactPins() {
  const connection = useContext(TerminalConnectionContext);
  const workspace = useLiveWorkspace(connection);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(ARTIFACT_PINS_CAPABILITY);
  const send = async (operation: WorkspaceOperation) => {
    const current = connection?.workspace;
    if (!connection || !current) throw new Error("Reconnect to pin artifacts.");
    const result = await connection.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: current.epoch,
      operation,
    });
    if (result.outcome.status === "rejected") throw new Error(result.outcome.message);
  };
  const project = (projectId: string) =>
    connection?.workspace?.projects.find((item) => item.id === projectId);
  const pin = (projectId: string, pin: ArtifactPin) => {
    const owner = project(projectId);
    if (!owner) return Promise.reject(new Error("This workspace is closed."));
    return send({ kind: "artifact.pin", projectId, expectedVersion: owner.version, pin });
  };
  const unpin = (projectId: string, pinId: string) => {
    const owner = project(projectId);
    if (!owner) return Promise.reject(new Error("This workspace is closed."));
    return send({ kind: "artifact.unpin", projectId, expectedVersion: owner.version, pinId });
  };
  return {
    workspace,
    supported,
    pinFile: (projectId: string, path: string) =>
      pin(projectId, { id: crypto.randomUUID(), kind: "file", path }),
    pinPreview: (projectId: string, port: number, name: string) =>
      pin(projectId, {
        id: crypto.randomUUID(),
        kind: "preview",
        port,
        name: name.trim().slice(0, 120) || `Port ${port}`,
      }),
    unpin,
  };
}
