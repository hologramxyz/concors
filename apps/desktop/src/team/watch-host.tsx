import { useContext, useEffect, useRef } from "react";
import type { ChatShare } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { WatchTarget } from "@concors/protocol";
import { api } from "@/auth/api";
import { useApiResource } from "@/data/api-resource";
import { useFleet } from "@/machines/fleet-context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { steerText } from "./share-choices";
import { useTeam } from "./state";

import { canWatch, forbidden, supportsActivity } from "./watch-state";

type PublishedShare = Pick<
  ChatShare,
  | "id"
  | "teamId"
  | "roomId"
  | "hostId"
  | "revoked"
  | "machineId"
  | "projectId"
  | "sessionId"
  | "access"
>;

/** The owner contributes only the named session on its original machine. The relay expires
 * in 15 seconds without a heartbeat and checks the audience on every read and write. */
export function WatchPublisher({
  teamId,
  machineId,
  shares,
  elsewhere,
}: {
  teamId: string;
  machineId: string;
  shares: readonly PublishedShare[];
  /** A team its owner does not have open, whose people are read for their names. */
  elsewhere?: boolean;
}) {
  const { user, home, data } = useTeam();
  const local = useContext(TerminalConnectionContext);
  const fleet = useFleet();
  const team = useApiResource("team:" + teamId, () => api.teamView(teamId), {
    enabled: !!user && !!elsewhere,
  });
  const names = elsewhere ? team.data?.members : data.data?.members;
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
        names={names}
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
          const sent = await connection.requestAgent(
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
          );
          // Another device queued it under a different name for its sender: it is in, and
          // refusing it here for good would hold back every message behind it.
          if (sent.outcome.status === "error" && !/already used/i.test(sent.outcome.message)) break;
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
