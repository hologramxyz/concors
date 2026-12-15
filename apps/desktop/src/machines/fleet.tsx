import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Machine } from "@concors/api-client";
import type { DaemonEndpoint } from "@concors/daemon-client";
import { DEFAULT_TERMINAL_PROFILES, type AgentInfo } from "@concors/protocol";
import { AgentsProvider } from "@/agents/state";
import { useAgents, AgentsContext, AgentStartedContext } from "@/agents/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { TerminalProfilesContext } from "@/terminal/profiles-context";
import { BackgroundTerminalsContext } from "@/terminal/background-terminals";
import { useDaemonConnection, type DaemonConnectionHandle } from "@/daemon/use-daemon-connection";
import { resolveHostEndpoint } from "@/daemon/resolve-endpoint";
import { TeamBindingContext } from "@/team/state";
import { TeamActionRunner } from "@/team/runner";
import { LOCAL_HOST, machineHost, machineAvailability, type Host } from "@/workspace/machines";
import { channelKey, usePersonalChannels, type PersonalChannel } from "@/personal/channels";
import { TeamContext, useTeam } from "@/team/state";
import type { SessionPane } from "@/workspace/session-pane";

export type Destination =
  | { kind: "agent"; id: string }
  | { kind: "pane"; pane: SessionPane }
  | { kind: "project"; id: string; tab?: string }
  | { kind: "new" | "clone" | "open" }
  | { kind: "pull-requests"; projectId?: string | undefined; repository?: string | undefined }
  | { kind: "teams"; then: () => void }
  | { kind: "resources" };

export interface Source {
  host: Host;
  icon?: string | null | undefined;
  indexed?:boolean;
  connection: Pick<DaemonConnectionHandle,"state"|"workspace"|"transport"|"execute"|"link"|"failed">;
  agents: AgentInfo[];
  channels: PersonalChannel[];
  canEdit: boolean;
}

export interface Fleet {
  sources: Source[];
  unavailable: { id: string; label: string }[];
  focused: string;
  visit: (host: Host, target: Destination) => void;
  report: (error: unknown) => void;
}
export const FleetContext = createContext<Fleet | null>(null);
export const useFleet = () => useContext(FleetContext);
export const resourceKey = (machine: string, id: string) => JSON.stringify([machine, id]);

// Machine discovery is account-scoped. Only API records may supply remote URLs.
function hosts(machines: readonly Machine[], fetchedAt: number, current: Host) {
  const entries = new Map([[LOCAL_HOST.machineId, LOCAL_HOST]]);
  for (const m of machines) {
    if (m.id === "local" || machineAvailability(m, fetchedAt) !== "connectable") continue;
    try {
      entries.set(m.id, machineHost(m));
    } catch {
      /* Ignore an invalid endpoint. */
    }
  }
  if (!entries.has(current.machineId)) entries.set(current.machineId, current);
  return [...entries.values()];
}

type Publish = (host: Host, source: Source | null) => void;
function Observe({
  host,
  connection,
  account,
  publish,
}: {
  host: Host;
  connection: DaemonConnectionHandle;
  account: string | null;
  publish: Publish;
}) {
  const agents = useAgents();
  const { workspace, state, workspaceReady } = connection;
  const { channels } = usePersonalChannels(
    workspace ? channelKey(account, workspace.machineId) : null,
  );
  useEffect(() => {
    publish(host, {
      host,
      connection,
      channels,
      agents,
      canEdit: state.status === "ready" && workspaceReady,
    });
    return () => publish(host, null);
  }, [host, connection, agents, channels, publish, state.status, workspaceReady]);
  return <TeamActionRunner machine={host.machineId} workspace={workspace} />;
}

function BackgroundMachine({
  host,
  scope,
  local,
  account,
  publish,
}: {
  host: Host;
  scope: string;
  local: DaemonEndpoint | null;
  account: string | null;
  publish: Publish;
}) {
  const endpoint = useMemo(() => resolveHostEndpoint(host, local), [host, local]);
  const connection = useDaemonConnection(endpoint, host.machineId, scope);
  return (
    <TerminalConnectionContext value={connection.transport}>
      <AgentsProvider connection={connection.transport}>
        <Observe host={host} connection={connection} account={account} publish={publish} />
      </AgentsProvider>
    </TerminalConnectionContext>
  );
}

export function FleetProvider({
  current,
  scope,
  local,
  account,
  machines,
  fetchedAt,
  connection,
  canEdit,
  visit,
  report,
  children,
}: {
  current: Host;
  scope: string;
  local: DaemonEndpoint | null;
  account: string | null;
  machines: readonly Machine[] | null;
  fetchedAt: number | null;
  connection: DaemonConnectionHandle;
  canEdit: boolean;
  children: ReactNode;
} & Pick<Fleet, "report" | "visit">) {
  const agents = useAgents();
  const { personal } = useTeam();
  const list = useMemo(
    () => hosts(machines ?? [], fetchedAt ?? 0, current),
    [machines, fetchedAt, current],
  );
  const [others, setOthers] = useState(new Map<string, Source>());
  const publish = useMemo<Publish>(
    () => (host, source) =>
      setOthers((old) => {
        const next = new Map(old);
        if (source) next.set(host.machineId, source);
        else next.delete(host.machineId);
        return next;
      }),
    [],
  );
  const focused = current.machineId;
  const sources = list
    .flatMap<Source>((host) => {
      if (host.machineId === focused)
        return [{ host, connection, agents, channels: personal.channels, canEdit }];
      const other = others.get(host.machineId);
      return other && JSON.stringify(other.host.connections) === JSON.stringify(host.connections)
        ? [{ ...other, host }]
        : [];
    })
    .map((s) => ({ ...s, icon: machines?.find((m) => m.id === s.host.machineId)?.icon }));
  const unavailable = (machines ?? [])
    .filter((m) => m.status !== "deleted" && !list.some((h) => h.machineId === m.id))
    .map((m) => ({ id: m.id, label: m.name + " " + machineAvailability(m, fetchedAt ?? 0) }));
  return (
    <FleetContext value={{ sources, focused, visit, report, unavailable }}>
      {list.map(
        (host) =>
          host.machineId !== focused && (
            <BackgroundMachine
              key={host.machineId}
              host={host}
              scope={scope}
              local={local}
              account={account}
              publish={publish}
            />
          ),
      )}
      {children}
    </FleetContext>
  );
}

// Context consumers must address the daemon that owns the row, including after a reconnect.
export function MachineScope({
  source,
  children,
}: {
  source: Source | undefined;
  children: ReactNode;
}) {
  const fleet = useFleet();
  const team = useTeam();
  if (!source || !fleet || source.host.machineId === fleet.focused) return children;
  const { host, connection, agents, canEdit } = source;
  const { workspace, transport, state } = connection;
  const binding =
    canEdit && workspace && transport?.workspace?.machineId === workspace.machineId
      ? { machine: host.machineId, daemonId: workspace.machineId }
      : null;
  return (
    <TerminalConnectionContext value={transport}>
      <AgentsContext value={agents}>
        <AgentStartedContext value={(id) => fleet.visit(host, { kind: "agent", id })}>
          <BackgroundTerminalsContext value={null}>
            <TerminalProfilesContext
              value={{
                profiles: workspace?.terminalProfiles ?? DEFAULT_TERMINAL_PROFILES,
                supported:
                  state.status === "ready" &&
                  !!state.daemon.capabilities?.includes("terminal-profiles"),
              }}
            >
              <TeamContext
                value={{
                  ...team,
                  go: (section, room, item) =>
                    fleet.visit(host, { kind: "teams", then: () => team.go(section, room, item) }),
                }}
              >
                <TeamBindingContext value={binding}>{children}</TeamBindingContext>
              </TeamContext>
            </TerminalProfilesContext>
          </BackgroundTerminalsContext>
        </AgentStartedContext>
      </AgentsContext>
    </TerminalConnectionContext>
  );
}
