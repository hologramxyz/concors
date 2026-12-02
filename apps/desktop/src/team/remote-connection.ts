import { createContext, useEffect, useMemo, useState } from "react";
import type { SharedMachine } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { AgentInfo } from "@concors/protocol";
import { resolveHostEndpoint } from "@/daemon/resolve-endpoint";
import { useDaemonConnection, type DaemonConnectionHandle } from "@/daemon/use-daemon-connection";
import { useSharedMachines } from "@/machines/use-machines";
import { sharedHost } from "./shared";

/*
 * Reaching teammates' machines from this window: what is shared with this person, and one
 * connection per shared machine, kept by the app's connection pool like the machine in view.
 */

/** Present where panes may reach other machines: the desktop window, signed in. */
export interface RemoteChats {
  /** The account scope connections are kept under (see `useDaemonConnection`). */
  readonly scope: string;
}
export const RemoteChatsContext = createContext<RemoteChats | null>(null);

/** The control plane's word on what is shared with this person, refreshed while in use. */
export function useSharedWithMe(enabled: boolean) {
  const shared = useSharedMachines(enabled);
  const { resource } = shared;
  useEffect(() => {
    if (!enabled) return;
    // Sharing changes on someone else's machine; a minute is soon enough to notice.
    const timer = setInterval(() => void resource.load(60_000), 60_000);
    return () => clearInterval(timer);
  }, [enabled, resource]);
  return shared;
}

/** One connection per shared machine, kept by the app's pool alongside the machine in view. */
export function useSharedConnection(
  entry: SharedMachine | undefined,
  scope: string,
): DaemonConnectionHandle {
  const host = entry ? sharedHost(entry) : null;
  const url = host?.connections[0]?.kind === "direct" ? host.connections[0].url : null;
  const endpoint = useMemo(
    () => (host && url ? resolveHostEndpoint(host, null) : null),
    // The host is rebuilt from the list on every render; its address is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url],
  );
  return useDaemonConnection(
    entry?.machine.status === "running" ? endpoint : null,
    entry?.machine.id ?? "",
    scope,
  );
}

/** The chats a connection shows, kept current as `AgentsProvider` keeps the window's. */
export function useConnectionAgents(connection: DaemonConnection | null): readonly AgentInfo[] {
  const [agents, setAgents] = useState<{ connection: DaemonConnection; agents: AgentInfo[] }>();
  useEffect(
    () =>
      connection?.onAgent((event) => {
        if (event.type !== "agent.item") setAgents({ connection, agents: [...connection.agents] });
      }),
    [connection],
  );
  return agents?.connection === connection ? agents.agents : [];
}
