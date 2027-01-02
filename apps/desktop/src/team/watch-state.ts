import { useEffect, useState } from "react";
import { ApiError, type ChatSnapshot } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import {
  WATCH_ACTIVITY_CAPABILITY,
  WATCH_BOT_START_CAPABILITY,
  WATCH_EXPORT_CAPABILITY,
  type WatchTarget,
} from "@concors/protocol";
import { api } from "@/auth/api";
import { useTeam } from "./state";

type Target = Omit<WatchTarget, "workspaceMachineId">;

export function canWatch(
  connection: DaemonConnection | null | undefined,
): connection is DaemonConnection {
  return (
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(WATCH_EXPORT_CAPABILITY) &&
    !!connection.workspace
  );
}

/** An older machine shares a chat a bot started only with the channel that asked for it. */
export function sharesBotStarts(connection: DaemonConnection | null | undefined) {
  return (
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(WATCH_BOT_START_CAPABILITY)
  );
}

export function supportsActivity(connection: DaemonConnection) {
  return (
    connection.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(WATCH_ACTIVITY_CAPABILITY)
  );
}

/** Called only from the host's explicit confirmation, never as a result of finding a remote card. */
export async function grantWatch(
  connection: DaemonConnection,
  target: Target,
  activity = false,
): Promise<string> {
  if (!canWatch(connection) || !connection.workspace)
    throw new Error("Connect an updated machine to share this chat.");
  const result = await connection.requestWatch({
    kind: "grant",
    ...(activity && supportsActivity(connection) && { activity: true as const }),
    target: {
      teamId: target.teamId,
      roomId: target.roomId,
      hostId: target.hostId,
      machineId: target.machineId,
      projectId: target.projectId,
      sessionId: target.sessionId,
      workspaceMachineId: connection.workspace.machineId,
    },
  });
  if (result.kind === "error") throw new Error(result.message);
  if (result.kind !== "granted") throw new Error("Cannot share this chat.");
  return result.grantId;
}

export async function revokeWatch(connection: DaemonConnection, grantId: string) {
  const result = await connection.requestWatch({ kind: "revoke", grantId });
  if (result.kind !== "revoked") throw new Error("Could not remove the local chat grant.");
}

export function forbidden(error: unknown) {
  return error instanceof ApiError && [401, 403, 404, 410].includes(error.status);
}

interface Watched {
  snapshot: ChatSnapshot | null;
  status: "loading" | "ready" | "offline" | "revoked";
}

const loading: Watched = { snapshot: null, status: "loading" };

/** No persistent cache or previous data on navigation. A failed or stalled permission
 * check clears the transcript. Returning to a hidden tab always rechecks membership. */
export function useWatchSnapshot(teamId: string, shareId: string | null | undefined): Watched {
  const { user } = useTeam();
  const key = JSON.stringify([user, teamId, shareId]);
  const [entry, setEntry] = useState<(Watched & { key: string }) | null>(null);
  if (entry && entry.key !== key) setEntry(null);
  useEffect(() => {
    if (!shareId || !teamId || !user) return;
    const id = shareId;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout>;
    const update = (state: Watched) => setEntry({ ...state, key });
    async function check() {
      const current = ++generation;
      clearTimeout(timer);
      if (document.hidden) {
        update(loading);
        return;
      }
      // A hung request must not leave a previously authorized snapshot on screen.
      timer = setTimeout(() => {
        generation++;
        update({ status: "offline", snapshot: null });
        timer = setTimeout(() => void check(), 2000);
      }, 5000);
      try {
        const { snapshot } = await api.watchChat(teamId, id);
        if (current !== generation) return;
        clearTimeout(timer);
        update({ snapshot, status: snapshot ? "ready" : "offline" });
      } catch (error) {
        if (current !== generation) return;
        clearTimeout(timer);
        if (forbidden(error)) {
          update({ status: "revoked", snapshot: null });
          return;
        }
        update({ status: "offline", snapshot: null });
      }
      timer = setTimeout(() => void check(), 2000);
    }
    void check();
    document.addEventListener("visibilitychange", check);
    return () => {
      generation++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [user, key, teamId, shareId]);
  return entry?.key === key ? entry : loading;
}
