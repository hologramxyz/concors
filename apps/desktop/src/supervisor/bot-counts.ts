import type {
  AgentInfo,
  SupervisorDelivery,
  SupervisorHandoff,
  WorkspaceSnapshot,
} from "@concors/protocol";
import { supervisorProjects } from "@concors/protocol";
import type { OverviewRow } from "./overview-model";

/**
 * The chats each Supervisor answers for, by its container's ID. Each chat is in exactly one: its
 * owner's (the Supervisor that started it or first sent it work), or the original Supervisor's when
 * it has no owner, or one that is gone.
 */
export function supervisorChats(
  agents: readonly AgentInfo[],
  owners: readonly { sessionId: string; projectId: string }[],
  /** Every Supervisor's container ID, the original's included. */
  supervisorIds: readonly string[],
  /** The original Supervisor's container, which takes the chats nobody owns. */
  originalId?: string | undefined,
): Map<string, Set<string>> {
  const known = new Set(supervisorIds);
  const ownerOf = new Map(
    owners
      .filter(({ projectId }) => known.has(projectId))
      .map(({ sessionId, projectId }) => [sessionId, projectId]),
  );
  const chats = new Map<string, Set<string>>();
  for (const agent of agents) {
    if (agent.supervisor) continue;
    const home = ownerOf.get(agent.id) ?? originalId;
    if (!home) continue;
    const set = chats.get(home) ?? new Set<string>();
    set.add(agent.id);
    chats.set(home, set);
  }
  return chats;
}

/** Each Supervisor's own conversation, by its container's ID: the one its page shows. */
export function supervisorSessions(
  workspace: WorkspaceSnapshot | null | undefined,
): Map<string, string> {
  return new Map(
    (workspace ? supervisorProjects(workspace) : []).flatMap((project) => {
      const pane = project.tabs[0]?.nodes.find((node) => node.kind === "pane");
      return pane?.kind === "pane" && pane.sessionId ? [[project.id, pane.sessionId] as const] : [];
    }),
  );
}

/**
 * What needs the person, per Supervisor, by its container's ID: the one source every count and
 * list reads, so the sidebar row, the bot's header, its Overview, the board's badge and its Needs
 * you column always agree. A Supervisor's items are its own conversation's waiting approvals and
 * questions, and whatever waits in the chats it answers for (see `supervisorChats`); a hand-off it
 * was asked waits on the person through one of those, so it is never counted twice. `rows` are
 * Overview rows for those sessions; only Needs you rows are kept, newest first, as given.
 */
export function needsYouByBot(
  rows: readonly OverviewRow[],
  chats: ReadonlyMap<string, ReadonlySet<string>>,
  sessions: ReadonlyMap<string, string>,
): Map<string, OverviewRow[]> {
  const ownerOf = new Map<string, string>();
  for (const [projectId, set] of chats) for (const id of set) ownerOf.set(id, projectId);
  for (const [projectId, sessionId] of sessions) ownerOf.set(sessionId, projectId);
  const byBot = new Map<string, OverviewRow[]>(
    [...new Set([...chats.keys(), ...sessions.keys()])].map((id) => [id, []]),
  );
  for (const row of rows) {
    if (row.group !== "Needs you") continue;
    const owner = ownerOf.get(row.agent.id);
    if (owner) byBot.get(owner)?.push(row);
  }
  return byBot;
}

/**
 * Which open hand-off each waiting session waits for, by session ID: the asked bot's own
 * conversation while it works on the request, or a chat that bot sent work to since it was asked.
 * The board shows such an item as the hand-off's card, under the request it came from.
 */
export function handoffWaits(
  rows: readonly OverviewRow[],
  handoffs: readonly SupervisorHandoff[],
  deliveries: readonly SupervisorDelivery[],
): Map<string, SupervisorHandoff> {
  const open = handoffs.filter((h) => h.status === "in progress" || h.status === "needs you");
  const waits = new Map<string, SupervisorHandoff>();
  for (const row of rows) {
    if (row.group !== "Needs you") continue;
    const id = row.agent.id;
    const handoff =
      open.find((h) => h.askedSessionId === id) ??
      open.find((h) =>
        deliveries.some(
          (d) =>
            d.sessionId === id && d.supervisorId === h.askedSessionId && d.createdAt >= h.createdAt,
        ),
      );
    if (handoff) waits.set(id, handoff);
  }
  return waits;
}
