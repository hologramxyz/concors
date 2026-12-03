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
import {
  actionableCount,
  canSeeChat,
  placeRows,
  type PlacedRow,
  type RowPlace,
  earlierFold,
  overviewChats,
  overviewRows,
  unseenDone,
  workspaceAgents,
} from "./overview-model";
import { useListedAgents } from "@/notifications/context";
import { isMachineOwner, useTeamAccess } from "@/team/access";
import { supervisorPane } from "./pane";
import { useOverviewSources, type OverviewSource } from "./overview-sources-store";

/**
 * What this Supervisor conversation has sent, newest first: the daemon's own delivery records,
 * which every Supervisor-capable daemon reports through `status`. Agent events say when a turn,
 * queue or request changed, so a burst of them is coalesced into one read. Supervisor is the
 * machine owner's alone, so a teammate's device (`enabled` off) reads nothing and waits for nothing.
 */
export function useSupervisorDeliveries(supervisorId: string | null, enabled = true) {
  const context = useContext(TerminalConnectionContext);
  const connection = enabled ? context : null;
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
 * What Overview's button and its sidebar row count: the cards under Needs you this person can act
 * on, here and on the other machines Overview lists, and whether a finish nobody has opened waits
 * under Done. Both come from the rows Overview lists, so a closed chat it leaves out raises
 * neither, and nor does a card waiting on someone else or on a machine that is offline.
 */
export function useOverviewCount(workspace: WorkspaceSnapshot | null) {
  const all = useAgents();
  const access = useTeamAccess();
  const agents = workspaceAgents(all, workspace).filter((agent) => canSeeChat(access, agent));
  const { deliveries } = useSupervisorDeliveries(supervisorPane(workspace)?.sessionId ?? null);
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const others = useOverviewSources();
  const rows = [
    ...placeRows(overviewRows(agents, deliveries, shown, null, now, closed), HERE, access),
    ...others.flatMap((source) => sourceRows(source, now)),
  ];
  const blockers = actionableCount(rows);
  const unseen = rows.some((row) => unseenDone(row) && !row.place.offline);
  const label = blockers ? `Overview, ${blockers} need you` : unseen ? "Overview, new" : "Overview";
  return { blockers, unseen, label };
}
/** The machine in view, for counting; Overview itself names it. */
const HERE: RowPlace = { machineId: "", machine: "", mine: true, offline: false };

/** Another machine's rows, placed by what this person may do there (see `placeRows`). */
export function sourceRows(source: OverviewSource, now: number): PlacedRow[] {
  const known = workspaceAgents(source.agents, source.workspace).filter((agent) =>
    canSeeChat(source.access, agent),
  );
  const open = overviewChats(source.workspace, source.agents);
  // A chat shared on its own lists as an open one does, wherever its owner has it.
  const shown = new Set([...open.shown, ...source.sessionIds]);
  const closed = new Set([...open.closed].filter((id) => !source.sessionIds.has(id)));
  return placeRows(
    overviewRows(known, [], shown, null, now, closed),
    {
      machineId: source.machineId,
      machine: source.label,
      mine: source.mine,
      offline: source.offline,
    },
    source.access,
  );
}

/**
 * The rows Overview lists, with each one's gist once it has been read: the sessions in the
 * machine's workspaces, what Supervisor sent them, and their latest briefs. Folded rows need no
 * gist until Earlier is opened.
 */
export function useOverviewRows(
  workspace: WorkspaceSnapshot | null,
  supervisorId: string | null,
  earlierOpen: boolean,
  /** Whether the rows are on screen; a closed panel stays mounted to slide shut. */
  visible = true,
) {
  const all = useAgents();
  const access = useTeamAccess();
  const known = workspaceAgents(all, workspace).filter((agent) => canSeeChat(access, agent));
  const { deliveries, warning, loading } = useSupervisorDeliveries(
    supervisorId,
    isMachineOwner(access),
  );
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const listed = overviewRows(known, deliveries, shown, null, now, closed);
  const unopened = new Set(
    earlierOpen ? [] : earlierFold(listed.filter((row) => row.group === "Done")).earlier,
  );
  const briefs = useSupervisorBriefs(
    listed.filter((row) => !unopened.has(row)).map((row) => row.agent),
  );
  const rows = overviewRows(known, deliveries, shown, briefs, now, closed);
  // While Overview is open, what it lists needs no card on top of it.
  useListedAgents(visible ? rows.map((row) => row.agent.id).sort() : []);
  return { rows, warning, loading, now };
}

/** Workspace names by ID, closed workspaces included, for a row's "Workspace / Chat" line. */
export function workspaceNames(workspace: WorkspaceSnapshot | null) {
  const projects = [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])];
  return new Map(projects.map((project) => [project.id, project.name]));
}
