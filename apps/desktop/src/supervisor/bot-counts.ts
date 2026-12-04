import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import type { OverviewRow } from "./overview-model";

/**
 * The chats each Supervisor answers for, by its container's ID: those it owns, having started
 * them or sent them work first. A chat the person started and only the person has used belongs to
 * none, so it is on no board and in no count; it keeps its own row's dot. A chat owned by a
 * Supervisor that is gone belongs to none either.
 */
export function supervisorChats(
  agents: readonly AgentInfo[],
  owners: readonly { sessionId: string; projectId: string }[],
  /** Every Supervisor's container ID, the original's included. */
  supervisorIds: readonly string[],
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
    const home = ownerOf.get(agent.id);
    if (!home) continue;
    const set = chats.get(home) ?? new Set<string>();
    set.add(agent.id);
    chats.set(home, set);
  }
  return chats;
}

/**
 * There is one Supervisor in the app: a chat a bot owns (bots are kept in the data, hidden) is
 * counted as the Supervisor's. Owners that are no Supervisor at all are left as they are, and
 * `supervisorChats` drops them.
 */
export function oneSupervisor(
  owners: readonly { sessionId: string; projectId: string }[],
  /** Every Supervisor's container ID, the original's and the hidden bots'. */
  supervisorIds: readonly string[],
  supervisorId: string | undefined,
): { sessionId: string; projectId: string }[] {
  const known = new Set(supervisorIds);
  return owners.map((owner) =>
    supervisorId && known.has(owner.projectId) ? { ...owner, projectId: supervisorId } : owner,
  );
}

/**
 * The Supervisor's own conversation, by its container's ID: the one its chat shows. A hidden
 * bot's own conversation is left out, so nothing in it is counted or listed.
 */
export function supervisorSessions(
  workspace: WorkspaceSnapshot | null | undefined,
): Map<string, string> {
  const pane = workspace?.supervisor?.tabs[0]?.nodes.find((node) => node.kind === "pane");
  return new Map(
    workspace?.supervisor && pane?.kind === "pane" && pane.sessionId
      ? [[workspace.supervisor.id, pane.sessionId]]
      : [],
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
