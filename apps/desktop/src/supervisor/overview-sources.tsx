import { useEffect, useMemo, type ReactNode } from "react";
import type { Machine, SharedMachine } from "@concors/api-client";
import { machineHost } from "@concors/client-core";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { AgentsContext } from "@/agents/context";
import { resolveHostEndpoint } from "@/daemon/resolve-endpoint";
import { useDaemonConnection, type DaemonConnectionHandle } from "@/daemon/use-daemon-connection";
import { useMachineList } from "@/machines/use-machines";
import { TeamAccessContext, useConnectionAccess } from "@/team/access";
import {
  useConnectionAgents,
  useSharedConnection,
  useSharedWithMe,
} from "@/team/remote-connection";
import { machineOf, sharedHost } from "@/team/shared";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { lastSeen, publish, type OverviewSource } from "./overview-sources-store";

/*
 * The other machines Overview lists, besides the one in view: teammates' machines that share
 * something with this person, and this person's own other machines. Each is reached the way a
 * shared chat's pane reaches it (the app's connection pool, this person's own machine token), so
 * each machine decides what it sends, as it does for that pane. The window keeps one feed per
 * machine running while signed in (`OverviewFeeds`); Overview and its sidebar count read what they
 * say. A machine last seen this session that stops answering keeps its last word, marked offline;
 * one never seen shows nothing.
 */

/**
 * Keeps a machine's word current: live while it answers, its last word marked offline once it
 * stops, nothing when it was never seen this session or is gone (unshared, removed).
 */
function useFeed(
  machineId: string,
  live: Omit<OverviewSource, "offline" | "workspace"> & { workspace: WorkspaceSnapshot | null },
  answering: boolean,
) {
  const { workspace } = live;
  useEffect(() => {
    if (answering && workspace) {
      const source = { ...live, workspace, offline: false };
      lastSeen.set(machineId, source);
      publish(machineId, source);
      return;
    }
    const last = lastSeen.get(machineId);
    publish(machineId, last ? { ...last, offline: true, connection: null } : null);
    // What the machine says is what matters; the objects around it are rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    machineId,
    answering,
    workspace,
    live.agents,
    live.access,
    live.connection,
    live.label,
    live.sessionIds,
  ]);
  useEffect(() => () => publish(machineId, null), [machineId]);
}

function SharedFeed({ entry, scope }: { entry: SharedMachine; scope: string }) {
  const connection = useSharedConnection(entry, scope);
  const agents = useConnectionAgents(connection.transport);
  const access = useConnectionAccess(connection.transport);
  const answering =
    entry.machine.status === "running" &&
    !!sharedHost(entry) &&
    !connection.failed &&
    connection.state.status === "ready";
  const grants = entry.grants;
  const sessionIds = useMemo(
    () => new Set(grants.flatMap((grant) => (grant.s ? [grant.s] : []))),
    [grants],
  );
  useFeed(
    entry.machine.id,
    {
      machineId: entry.machine.id,
      label: machineOf(entry.owner.name || "Teammate"),
      mine: false,
      connection: connection.transport,
      workspace: connection.workspace,
      agents,
      access,
      open: { kind: "shared", entry },
      sessionIds,
    },
    answering,
  );
  return null;
}

const NO_SESSIONS: ReadonlySet<string> = new Set();

function OwnFeed({ machine, scope }: { machine: Machine; scope: string }) {
  const hostname = machine.hostname;
  const endpoint = useMemo(() => {
    if (!hostname) return null;
    try {
      return resolveHostEndpoint(
        machineHost({ id: machine.id, name: machine.name, hostname }),
        null,
      );
    } catch {
      return null;
    }
    // The address is what matters; the name only labels the endpoint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine.id, hostname]);
  const running = machine.status === "running";
  const connection: DaemonConnectionHandle = useDaemonConnection(
    running ? endpoint : null,
    machine.id,
    scope,
  );
  const agents = useConnectionAgents(connection.transport);
  const access = useConnectionAccess(connection.transport);
  useFeed(
    machine.id,
    {
      machineId: machine.id,
      label: machine.name,
      mine: true,
      connection: connection.transport,
      workspace: connection.workspace,
      agents,
      access,
      open: { kind: "own", machine },
      sessionIds: NO_SESSIONS,
    },
    running && !!endpoint && !connection.failed && connection.state.status === "ready",
  );
  return null;
}

/**
 * The feeds, one per other machine: rendered once by the desktop window while signed in. A phone
 * reaches one machine at a time, so it renders none and its Overview lists the machine in view.
 */
export function OverviewFeeds({
  scope,
  organizationId,
  userId,
  currentMachineId,
}: {
  scope: string;
  organizationId: string | undefined;
  userId: string;
  currentMachineId: string;
}) {
  const shared = useSharedWithMe(true).data ?? [];
  const machines = useMachineList(organizationId).data ?? [];
  const sharedIds = new Set(shared.map((entry) => entry.machine.id));
  const own = machines.filter(
    (machine) =>
      machine.id !== currentMachineId &&
      !sharedIds.has(machine.id) &&
      machine.createdByUserId === userId &&
      !machine.deletedAt,
  );
  return (
    <>
      {shared
        .filter((entry) => entry.machine.id !== currentMachineId)
        .map((entry) => (
          <SharedFeed key={entry.machine.id} entry={entry} scope={scope} />
        ))}
      {own.map((machine) => (
        <OwnFeed key={machine.id} machine={machine} scope={scope} />
      ))}
    </>
  );
}

/**
 * Everything under it reads that machine: its connection, chats and who this person is there, so
 * a card's answers, explanation and owner come from the machine the chat is on.
 */
export function SourceScope({
  source,
  children,
}: {
  source: OverviewSource | undefined;
  children: ReactNode;
}) {
  if (!source) return children;
  return (
    <TerminalConnectionContext value={source.offline ? null : source.connection}>
      <AgentsContext value={source.agents as AgentInfo[]}>
        <TeamAccessContext value={source.access}>{children}</TeamAccessContext>
      </AgentsContext>
    </TerminalConnectionContext>
  );
}
