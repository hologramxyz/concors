import { useContext, useEffect, useMemo, useState } from "react";
import {
  SUPERVISOR_BRIEFS_CAPABILITY,
  type AgentInfo,
  type SupervisorBrief,
  type SupervisorDelivery,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useAgents } from "@/agents/context";
import { supervisorSessions } from "./bot-counts";
import {
  overviewChats,
  overviewRows,
  reviewKey,
  workspaceAgents,
  type OverviewRow,
} from "./overview-model";
import { useMinuteClock } from "@/workspace/sidebar-rows";

interface SupervisorStatus {
  deliveries: SupervisorDelivery[];
  /** Absent from daemons without bots. */
  watches: { supervisorId: string; sessionId: string }[];
  /** Each Supervisor's last message, by its container's ID. */
  latest: { projectId: string; text: string }[];
  /** Which Supervisor's container each chat belongs to. */
  owners: { sessionId: string; projectId: string }[];
  /** Needs you items the person snoozed. Empty from daemons without snoozing. */
  snoozed: { sessionId: string; key: string; until: string | null }[];
}

/** Asked for when the daemon's Supervisor state changed without a chat changing: a snooze. */
const STATUS_CHANGED = "concors:supervisor-status";

/** Reads the daemon's Supervisor records again now, as a snooze or its Undo needs. */
export function refreshSupervisorStatus() {
  window.dispatchEvent(new Event(STATUS_CHANGED));
}

/**
 * The daemon's own Supervisor records, read through `status`: every delivery any Supervisor
 * conversation sent, newest first, and the chats each one follows. Agent events say when a turn,
 * queue or request changed, so a burst of them is coalesced into one read.
 */
function useSupervisorStatus() {
  const connection = useContext(TerminalConnectionContext);
  const [loaded, setLoaded] = useState<{
    connection: typeof connection;
    status: SupervisorStatus | null;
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
          status: {
            deliveries: result.outcome.deliveries,
            watches: result.outcome.watches ?? [],
            latest: result.outcome.latest ?? [],
            owners: result.outcome.owners ?? [],
            snoozed: result.outcome.snoozed ?? [],
          },
          warning: null,
        });
      } catch (cause) {
        if (disposed || request !== generation) return;
        setLoaded((previous) => ({
          connection,
          status: previous?.connection === connection ? previous.status : null,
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
    const changed = () => void read();
    window.addEventListener(STATUS_CHANGED, changed);
    return () => {
      disposed = true;
      clearTimeout(timer);
      off();
      window.removeEventListener(STATUS_CHANGED, changed);
    };
  }, [connection]);
  const current = loaded?.connection === connection ? loaded : null;
  return {
    status: current?.status ?? null,
    error: current?.warning ?? null,
    loading: !!connection && !current,
  };
}

/** The snoozed items still away at `now`, as "session key". */
export function snoozedKeys(
  snoozed: readonly { sessionId: string; key: string; until: string | null }[],
  now: number,
): Set<string> {
  return new Set(
    snoozed
      .filter((item) => !item.until || Date.parse(item.until) > now)
      .map((item) => `${item.sessionId} ${item.key}`),
  );
}

/** The Needs you items snoozed now, as "session key", for a Needs you message to leave out. */
export function useSnoozed(): Set<string> {
  const { status } = useSupervisorStatus();
  const now = useMinuteClock();
  return snoozedKeys(status?.snoozed ?? [], now);
}

/** What this Supervisor conversation has sent, newest first. */
export function useSupervisorDeliveries(supervisorId: string | null) {
  const { status, error, loading } = useSupervisorStatus();
  const deliveries = useMemo(
    () => (status?.deliveries ?? []).filter((item) => item.supervisorId === supervisorId),
    [status, supervisorId],
  );
  return { deliveries, warning: error, loading };
}

/**
 * The sessions Overview can list: every chat in the machine's workspaces, open or closed, and the
 * Supervisor's own conversation, which is listed only while it waits on the person.
 */
function useOverviewAgents(workspace: WorkspaceSnapshot | null) {
  const all = useAgents();
  const own = new Set(supervisorSessions(workspace).values());
  return {
    all,
    own,
    agents: [...workspaceAgents(all, workspace), ...all.filter((agent) => own.has(agent.id))],
  };
}

/**
 * What needs the person, newest first: the one source every count and Needs you list reads, so
 * Overview's sidebar row, the Supervisor's button, the Needs you group and the review dialog always
 * agree. Each row carries its brief, which the review dialog shows.
 */
export function useNeedsYou(workspace: WorkspaceSnapshot | null): OverviewRow[] {
  const { status } = useSupervisorStatus();
  const { all, own, agents } = useOverviewAgents(workspace);
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const deliveries = status?.deliveries ?? [];
  // A snoozed item leaves every list and count until its time, or until its chat changes.
  const snoozed = snoozedKeys(status?.snoozed ?? [], now);
  const waiting = (briefs: Parameters<typeof overviewRows>[3]) =>
    overviewRows(agents, deliveries, shown, briefs, now, closed, own).filter(
      (row) => row.group === "Needs you" && !snoozed.has(`${row.agent.id} ${reviewKey(row)}`),
    );
  const briefs = useSupervisorBriefs(waiting(null).map((row) => row.agent));
  return waiting(briefs);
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
 * Everything Overview shows, List and Board alike, newest first: every chat that has replied,
 * grouped by what it needs (see `overviewRows`), with its latest update. Needs you comes from the
 * shared source (see `useNeedsYou`). Folded finishes from past days need no update until shown.
 */
export function useOverviewRows(workspace: WorkspaceSnapshot | null) {
  const { status, error, loading } = useSupervisorStatus();
  const { all, own, agents } = useOverviewAgents(workspace);
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const deliveries = status?.deliveries ?? [];
  const listed = overviewRows(agents, deliveries, shown, null, now, closed, own);
  const briefs = useSupervisorBriefs(
    listed.filter((row) => row.group !== "Needs you" && !row.earlier).map((row) => row.agent),
  );
  const waiting = useNeedsYou(workspace);
  const rows = [
    ...waiting,
    ...overviewRows(agents, deliveries, shown, briefs, now, closed, own).filter(
      (row) => row.group !== "Needs you",
    ),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { rows, now, warning: error, loading };
}
