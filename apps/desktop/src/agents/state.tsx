import { AgentsContext, AgentStartedContext, AGENT_STATUS, agentDisplayStatus } from "./context";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { seenUpdatesVersion, startSeenMemory, subscribeSeenUpdates } from "./seen-updates";
import type { DaemonConnection } from "@concors/daemon-client";
import type { AccessStateMessage, AgentInfo } from "@concors/protocol";
import { TeamAccessContext } from "@/team/access";
export function AgentsProvider({
  connection,
  onStarted,
  children,
}: {
  connection: DaemonConnection | null;
  onStarted?: ((sessionId: string) => void) | undefined;
  children: React.ReactNode;
}) {
  const [replica, setReplica] = useState<{
    connection: DaemonConnection;
    agents: AgentInfo[];
  } | null>(null);
  useEffect(
    () =>
      connection?.onAgent((event) => {
        if (event.type !== "agent.item") setReplica({ connection, agents: connection.agents });
      }),
    [connection],
  );
  useState(startSeenMemory);
  // Seeing a failed chat or a finished CLI changes no session, so its dot goes by repainting
  // everything that shows one.
  const updatesSeen = useSyncExternalStore(subscribeSeenUpdates, seenUpdatesVersion);
  const agents = useMemo(
    () => [...(replica?.connection === connection ? (replica?.agents ?? []) : [])],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [replica, connection, updatesSeen],
  );
  // Who this device is on the machine travels with its chats: both come from the same connection.
  const [access, setAccess] = useState<{
    connection: DaemonConnection;
    access: AccessStateMessage | null;
  } | null>(null);
  useEffect(
    () => connection?.subscribeAccess((next) => setAccess({ connection, access: next })),
    [connection],
  );
  return (
    <AgentsContext value={agents}>
      <TeamAccessContext value={access?.connection === connection ? access.access : null}>
        <AgentStartedContext value={onStarted}>{children}</AgentStartedContext>
      </TeamAccessContext>
    </AgentsContext>
  );
}
export function AgentStatus({ agent }: { agent: AgentInfo }) {
  const active = ["starting", "working", "needs_input"].includes(agent.status);
  const status = agentDisplayStatus(agent);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  const seconds = agent.turnStartedAt
    ? Math.max(
        0,
        Math.floor(
          ((active ? now : Date.parse(agent.updatedAt)) - Date.parse(agent.turnStartedAt)) / 1000,
        ),
      )
    : null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
      aria-label={`Agent status: ${AGENT_STATUS[status]}`}
    >
      <span
        className={`size-[5px] rounded-full ${agent.status === "needs_input" ? "bg-amber-500" : agent.status === "failed" ? "bg-destructive" : status === "working" || status === "starting" ? "animate-pulse bg-primary" : status === "done" ? "bg-emerald-500" : "bg-muted-foreground"}`}
      />
      {AGENT_STATUS[status]}
      {agent.attention && !agent.attention.seen && (
        <span aria-label="Unread agent update" className="rounded bg-primary/15 px-1 text-primary">
          New
        </span>
      )}
      {seconds !== null && (
        <span className="tabular-nums">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
      )}
    </span>
  );
}
