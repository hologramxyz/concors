import { useContext, useEffect, useMemo, useState } from "react";
import {
  SUPERVISOR_BRIEFS_CAPABILITY,
  type AgentInfo,
  type SupervisorBrief,
  type SupervisorDelivery,
  type SupervisorHandoff,
  type WorkspaceSnapshot,
  supervisorProjects,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useAgents } from "@/agents/context";
import { handoffWaits, needsYouByBot, supervisorChats, supervisorSessions } from "./bot-counts";
import { botShape } from "./bot-shapes";
import { briefLine } from "./brief";
import { botOf } from "./pane";
import { overviewChats, overviewRows, workspaceAgents, type OverviewRow } from "./overview-model";
import { useMinuteClock } from "@/workspace/sidebar-rows";

interface SupervisorStatus {
  deliveries: SupervisorDelivery[];
  /** Absent from daemons without bots. */
  watches: { supervisorId: string; sessionId: string }[];
  /** Each Supervisor's last message, by its container's ID. */
  latest: { projectId: string; text: string }[];
  /** Which Supervisor's container each chat belongs to. */
  owners: { sessionId: string; projectId: string }[];
  /** Every hand-off between bots, newest first. */
  handoffs: SupervisorHandoff[];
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
            handoffs: result.outcome.handoffs ?? [],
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
    return () => {
      disposed = true;
      clearTimeout(timer);
      off();
    };
  }, [connection]);
  const current = loaded?.connection === connection ? loaded : null;
  return {
    status: current?.status ?? null,
    error: current?.warning ?? null,
    loading: !!connection && !current,
  };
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

/** Each chat's owning Supervisor, by session ID: its shape and name, for the chat's row. */
export function useChatOwners(workspace: WorkspaceSnapshot | null) {
  const { status } = useSupervisorStatus();
  return useMemo(
    () =>
      new Map(
        (status?.owners ?? []).flatMap(({ sessionId, projectId }) => {
          const bot = botOf(workspace, projectId);
          if (!bot && workspace?.supervisor?.id !== projectId) return [];
          return [
            [
              sessionId,
              {
                shape: botShape(workspace, bot?.id ?? null),
                name: bot?.name ?? "Supervisor",
                botId: bot?.id ?? null,
              },
            ] as const,
          ];
        }),
      ),
    [status, workspace],
  );
}

/** The bot that owns each chat a bot owns, by session ID: the original's chats are left out. */
export function useBotOwners(workspace: WorkspaceSnapshot | null) {
  const { status } = useSupervisorStatus();
  return useMemo(
    () =>
      new Map(
        (status?.owners ?? []).flatMap(({ sessionId, projectId }) =>
          botOf(workspace, projectId) ? [[sessionId, projectId] as const] : [],
        ),
      ),
    [status, workspace],
  );
}

/**
 * What the sidebar's Bots rows show, by each Supervisor's container ID: its Needs you count (see
 * `useNeedsYou`) and its last message.
 */
export function useSupervisorSidebar(workspace: WorkspaceSnapshot | null) {
  const { status } = useSupervisorStatus();
  const waiting = useNeedsYou(workspace);
  return useMemo(
    () => ({
      counts: new Map([...waiting].map(([id, rows]) => [id, rows.length])),
      // Of those, the failed turns not yet seen: what the Kanban and Overview show as Failed.
      failed: new Map([...waiting].map(([id, rows]) => [id, failedRows(rows)])),
      // One plain line, as Overview shows a reply: no links, code marks or headings.
      latest: new Map((status?.latest ?? []).map((item) => [item.projectId, briefLine(item.text)])),
    }),
    [waiting, status],
  );
}

/**
 * What needs the person, per Supervisor, by its container's ID (see `needsYouByBot`): Needs you
 * rows, newest first. Every count and Needs you list reads this one source.
 */
export function useNeedsYou(workspace: WorkspaceSnapshot | null): Map<string, OverviewRow[]> {
  const { status } = useSupervisorStatus();
  const all = useAgents();
  const chats = useSupervisorChats(workspace);
  const sessions = supervisorSessions(workspace);
  const owned = new Set([...chats.values()].flatMap((set) => [...set]));
  const own = new Set(sessions.values());
  const agents = all.filter((agent) => owned.has(agent.id) || own.has(agent.id));
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const deliveries = status?.deliveries ?? [];
  const waiting = (briefs: Parameters<typeof overviewRows>[3]) =>
    overviewRows(agents, deliveries, shown, briefs, now, closed, own).filter(
      (row) => row.group === "Needs you",
    );
  const briefs = useSupervisorBriefs(waiting(null).map((row) => row.agent));
  return needsYouByBot(waiting(briefs), chats, sessions);
}

/**
 * Whose each waiting item is, for the Needs you review: the owning Supervisor's container ID by
 * session, and the open hand-off a session waits for (see `handoffWaits`), whose two bots it then
 * names, as the Kanban's card does.
 */
export function useNeedsYouOwners(workspace: WorkspaceSnapshot | null) {
  const { status } = useSupervisorStatus();
  const byBot = useNeedsYou(workspace);
  const owner = new Map<string, string>();
  for (const [projectId, rows] of byBot) for (const row of rows) owner.set(row.agent.id, projectId);
  const waits = handoffWaits(
    [...byBot.values()].flat(),
    status?.handoffs ?? [],
    status?.deliveries ?? [],
  );
  return { owner, waits };
}

/** The chats each Supervisor answers for, by its container's ID (see `supervisorChats`). */
export function useSupervisorChats(workspace: WorkspaceSnapshot | null) {
  const { status } = useSupervisorStatus();
  const all = useAgents();
  return useMemo(
    () =>
      supervisorChats(
        workspaceAgents(all, workspace),
        status?.owners ?? [],
        workspace ? supervisorProjects(workspace).map((project) => project.id) : [],
      ),
    [all, workspace, status],
  );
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
 * What the Supervisor's board shows: every chat some Supervisor owns, as Overview groups it, with
 * its owner, and every hand-off. A chat the person started and only the person has used is not
 * on it, until a bot sends it work.
 */
export function useBoard(workspace: WorkspaceSnapshot | null) {
  const { status } = useSupervisorStatus();
  const all = useAgents();
  const chats = useSupervisorChats(workspace);
  const owned = new Set([...chats.values()].flatMap((set) => [...set]));
  const known = workspaceAgents(all, workspace).filter((agent) => owned.has(agent.id));
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const deliveries = status?.deliveries ?? [];
  const listed = overviewRows(known, deliveries, shown, null, now, closed);
  const briefs = useSupervisorBriefs(listed.map((row) => row.agent));
  const waiting = useNeedsYou(workspace);
  // Needs you comes from the shared source, a bot's own items included; the rest as Overview's.
  const rows = [
    ...[...waiting.values()].flat(),
    ...overviewRows(known, deliveries, shown, briefs, now, closed).filter(
      (row) => row.group !== "Needs you",
    ),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const owner = new Map<string, string>();
  for (const [projectId, set] of chats) for (const id of set) owner.set(id, projectId);
  for (const [projectId, sessionId] of supervisorSessions(workspace))
    owner.set(sessionId, projectId);
  const handoffs = status?.handoffs ?? [];
  return {
    rows,
    /** The owning Supervisor's container ID, by chat. */
    owner,
    handoffs,
    /** The open hand-off each waiting session waits for (see `handoffWaits`). */
    waits: handoffWaits(rows, handoffs, deliveries),
    latest: new Map((status?.latest ?? []).map((item) => [item.projectId, briefLine(item.text)])),
    now,
  };
}

/** One bot's part of the board: the chats it owns, its own conversation, and its hand-offs. */
export function botBoard(
  board: ReturnType<typeof useBoard>,
  botId: string,
): ReturnType<typeof useBoard> {
  return {
    ...board,
    rows: board.rows.filter((row) => board.owner.get(row.agent.id) === botId),
    handoffs: board.handoffs.filter(
      (handoff) => handoff.askerId === botId || handoff.askedId === botId,
    ),
  };
}

/** Every hand-off between bots, newest first, as the daemon records them. */
export function useHandoffs(): SupervisorHandoff[] {
  return useSupervisorStatus().status?.handoffs ?? [];
}

/** How many of a Supervisor's Needs you rows are failed turns (see `needs` in overview-model). */
export function failedRows(rows: readonly OverviewRow[]): number {
  return rows.filter((row) => row.needs?.action === "Failed").length;
}
