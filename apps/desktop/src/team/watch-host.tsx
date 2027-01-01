import { useContext, useEffect, useRef } from "react";
import type { ChatShare } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { WatchTarget } from "@concors/protocol";
import { api } from "@/auth/api";
import { useFleet } from "@/machines/fleet-context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { steerText } from "./share-choices";
import { useTeam } from "./state";

import { canWatch, forbidden, supportsActivity } from "./watch-state";

/** The owner contributes only the named session on its original machine. The relay expires
 * in 15 seconds without a heartbeat and checks the audience on every read and write. */
export function WatchPublisher({
  teamId,
  machineId,
  shares,
}: {
  teamId: string;
  machineId: string;
  shares: readonly ChatShare[];
}) {
  const { user, home, data } = useTeam();
  const local = useContext(TerminalConnectionContext);
  const fleet = useFleet();
  if (!user) return null;
  return shares.map((share) => {
    if (
      share.teamId !== teamId ||
      share.hostId !== user ||
      share.revoked ||
      !share.machineId ||
      !share.projectId ||
      !share.sessionId
    )
      return null;
    const source = fleet?.sources.find((s) => !s.indexed && s.host.machineId === share.machineId);
    const connection = fleet
      ? source?.connection.transport
      : machineId === share.machineId
        ? local
        : null;
    if (!canWatch(connection) || !connection.workspace || (source && !source.canEdit)) return null;
    return (
      <PublishSession
        key={share.id}
        activity={!!home.data?.chatActivity && supportsActivity(connection)}
        connection={connection}
        grantId={share.id}
        steer={share.access === "steer"}
        names={data.data?.members}
        hostId={user}
        teamId={teamId}
        roomId={share.roomId}
        projectId={share.projectId}
        machineId={share.machineId}
        workspaceMachineId={connection.workspace.machineId}
        sessionId={share.sessionId}
      />
    );
  });
}

function PublishSession({
  connection,
  activity,
  grantId,
  steer,
  names,
  teamId,
  hostId,
  roomId,
  machineId,
  workspaceMachineId,
  projectId,
  sessionId,
}: WatchTarget & {
  connection: DaemonConnection;
  activity: boolean;
  grantId: string;
  steer: boolean;
  names: readonly { id: string; name: string }[] | undefined;
}) {
  const people = useRef(names);
  useEffect(() => {
    people.current = names;
  }, [names]);
  // Ids this app already queued. They are reported with the next snapshot, so a message
  // the server repeats after a failed report is never sent into the chat twice.
  const delivered = useRef<string[]>([]);
  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const target = { teamId, hostId, roomId, machineId, workspaceMachineId, projectId, sessionId };
    async function publish() {
      try {
        const result = await connection.requestWatch({
          kind: "snapshot",
          grantId,
          target,
          ...(activity && { activity: true as const }),
        });
        if (
          closed ||
          result.kind !== "snapshot" ||
          !canWatch(connection) ||
          connection.workspace?.machineId !== workspaceMachineId
        )
          return;
        const steered = delivered.current;
        const { steer: pending } = await api.publishChatSnapshot(teamId, grantId, {
          machineId,
          projectId,
          sessionId,
          ...result.snapshot,
          ...(steer && { steered }),
        });
        for (const message of pending ?? []) {
          if (closed) break;
          if (delivered.current.includes(message.id)) continue;
          const sent = await connection
            .requestAgent(
              {
                kind: "queue-add",
                sessionId,
                text: steerText(
                  people.current?.find((p) => p.id === message.userId)?.name,
                  message.text,
                ),
              },
              // The message's own ID: a phone and a desktop open on the same chat both fetch it
              // before either has acknowledged it, and the machine takes one request ID once.
              message.id,
            )
            .catch((error: unknown) => {
              // Another device queued it under a different name for its sender: it is in, and
              // refusing it here for good would hold back every message behind it.
              if (error instanceof Error && /already used/i.test(error.message)) return null;
              throw error;
            });
          if (sent?.outcome.status === "error") break;
          delivered.current = [...delivered.current.slice(-99), message.id];
        }
      } catch (error) {
        if (forbidden(error)) return;
      }
      if (!closed) timer = setTimeout(() => void publish(), 5000);
    }
    void publish();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [
    connection,
    activity,
    grantId,
    steer,
    teamId,
    hostId,
    roomId,
    machineId,
    workspaceMachineId,
    projectId,
    sessionId,
  ]);
  return null;
}
