import { useContext, useEffect, useState } from "react";
import {
  SUPERVISOR_BRIEFS_CAPABILITY,
  type AgentInfo,
  type SupervisorBrief,
  type SupervisorDelivery,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useAgents } from "@/agents/context";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { overviewChats, overviewRows, unseenDone, workspaceAgents } from "./overview-model";
import { supervisorPane } from "./pane";

/**
 * What this Supervisor conversation has sent, newest first: the daemon's own delivery records,
 * which every Supervisor-capable daemon reports through `status`. Agent events say when a turn,
 * queue or request changed, so a burst of them is coalesced into one read.
 */
export function useSupervisorDeliveries(supervisorId: string | null) {
  const connection = useContext(TerminalConnectionContext);
  const [loaded, setLoaded] = useState<{
    connection: typeof connection;
    supervisorId: string | null;
    deliveries: SupervisorDelivery[];
    warning: string | null;
  } | null>(null);
  useEffect(() => {
    if (!connection) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let generation = 0;
    const read = async () => {
      const request = ++generation;
      try {
        const result = await connection.requestSupervisor({ kind: "status" }, crypto.randomUUID());
        if (disposed || request !== generation) return;
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        setLoaded({
          connection,
          supervisorId,
          deliveries: result.outcome.deliveries.filter(
            (item) => item.supervisorId === supervisorId,
          ),
          warning: null,
        });
      } catch (cause) {
        if (disposed || request !== generation) return;
        setLoaded((previous) => ({
          connection,
          supervisorId,
          deliveries:
            previous?.connection === connection && previous.supervisorId === supervisorId
              ? previous.deliveries
              : [],
          warning: cause instanceof Error ? cause.message : "Could not load activity.",
        }));
      }
    };
    // Subscribing replays the current agent list, which makes the first read.
    const off = connection.onAgent((event) => {
      if (event.type !== "agent.state" && event.type !== "agent.list") return;
      timer ??= setTimeout(() => {
        timer = undefined;
        void read();
      }, 150);
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      off();
    };
  }, [connection, supervisorId]);
  const current =
    loaded?.connection === connection && loaded.supervisorId === supervisorId ? loaded : null;
  return {
    deliveries: current?.deliveries ?? [],
    warning: current?.warning ?? null,
    loading: !!connection && !current,
  };
}

/** How often a working session's latest update is read again. */
const WORKING_BRIEF_MS = 4000;

/**
 * The latest reply of each listed session, for Overview's one-line updates. A finished reply
 * changes only with its session's turn or status, so it is read again then; while a session works
 * its reply grows, so it is also read every few seconds. Null when the daemon cannot brief, and
 * Overview simply shows no updates.
 */
export function useSupervisorBriefs(sessions: readonly AgentInfo[]) {
  const connection = useContext(TerminalConnectionContext);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_BRIEFS_CAPABILITY);
  const [briefs, setBriefs] = useState<ReadonlyMap<string, SupervisorBrief>>(new Map());
  const key = sessions
    .slice(0, 64)
    .map(
      (agent) => `${agent.id} ${agent.turnId ?? ""} ${agent.status} ${agent.pending[0]?.id ?? ""}`,
    )
    .join("\n");
  useEffect(() => {
    if (!connection || !supported || !key) return;
    let current = true;
    const entries = key.split("\n").map((entry) => entry.split(" "));
    const sessionIds = entries.map(([id]) => id ?? "");
    const read = () =>
      void connection.requestSupervisor({ kind: "briefs", sessionIds }, crypto.randomUUID()).then(
        (result) => {
          if (current && result.outcome.status === "ok")
            setBriefs(new Map((result.outcome.briefs ?? []).map((b) => [b.sessionId, b])));
        },
        () => undefined,
      );
    const timer = setTimeout(read, 200);
    const working = entries.some(([, , status]) => status === "working" || status === "starting");
    const poll = working ? setInterval(read, WORKING_BRIEF_MS) : undefined;
    return () => {
      current = false;
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [connection, supported, key]);
  return supported ? briefs : null;
}

/**
 * What Overview's button and its sidebar row count: the sessions under Needs you, and whether a
 * finish nobody has opened waits under Done. Both come from the rows Overview lists, so a closed
 * chat it leaves out raises neither.
 */
export function useOverviewCount(workspace: WorkspaceSnapshot | null) {
  const all = useAgents();
  const agents = workspaceAgents(all, workspace);
  const { deliveries } = useSupervisorDeliveries(supervisorPane(workspace)?.sessionId ?? null);
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const rows = overviewRows(agents, deliveries, shown, null, now, closed);
  const blockers = rows.filter((row) => row.group === "Needs you").length;
  const unseen = rows.some(unseenDone);
  const label = blockers ? `Overview, ${blockers} need you` : unseen ? "Overview, new" : "Overview";
  return { blockers, unseen, label };
}
