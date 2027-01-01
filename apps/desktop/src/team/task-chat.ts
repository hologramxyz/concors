import type { TeamAction, TeamTask, TeamTaskTurn } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { AgentInfo, AgentOperation } from "@concors/protocol";
import type { Fleet } from "@/machines/fleet-context";

/** The host's own chat behind a task, when this app is connected to its machine. */
export function taskChat(task: TeamTask, user: string | null, fleet: Fleet | null) {
  if (!user || task.hostId !== user) return undefined;
  const source = fleet?.sources.find((s) => s.host.machineId === task.machineId && !s.indexed);
  const id = task.sessions?.at(-1);
  const agent =
    id && source?.connection.state.status === "ready"
      ? source.agents.find((a) => a.id === id && a.projectId === task.projectId)
      : undefined;
  return { source, agent };
}

const active = ({ status }: Pick<AgentInfo, "status">) =>
  status === "starting" || status === "working" || status === "needs_input";

/**
 * Whether a turn the task asked for has not ended. A chat that looks settled can still have one on
 * its way: what it shows until that starts is how the turn before went.
 */
export function turnUnended(
  task: Pick<TeamTask, "actions">,
  actions: Pick<TeamAction, "id" | "status" | "completionStatus">[],
  agent: Pick<AgentInfo, "status" | "queue" | "queuePaused"> | undefined,
) {
  return actions.some(
    ({ id, status, completionStatus }) =>
      task.actions.includes(id) &&
      !completionStatus &&
      (status === "claimed" ||
        (status === "done" &&
          (!agent ||
            active(agent) ||
            (!agent.queuePaused && !!agent.queue?.some((entry) => entry.id === id))))),
  );
}

const tries = { stop: 300, pause: 60 };
/**
 * Ends the turns this machine has taken for a task someone stopped or paused. One can end by itself
 * or still be on its way to its chat when the press arrives, so each is followed until the machine
 * says it is over. It reads the connection itself, because the person may have left the channel.
 */
export async function endTurns(
  chats: Pick<DaemonConnection, "agents" | "requestAgent">,
  turns: TeamTaskTurn[],
  kind: "stop" | "pause",
  pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms)),
) {
  let left = turns;
  let refused = "";
  const ask = async (operation: AgentOperation) =>
    (await chats.requestAgent(operation, crypto.randomUUID())).outcome;
  const over = async ({ id, sessionId }: TeamTaskTurn, attempt: number) => {
    const find = () =>
      chats.agents.find((a) => (sessionId ? a.id === sessionId : a.botStart?.actionId === id));
    const chat = find();
    if (!chat) return false;
    const at = { sessionId: chat.id, id };
    if (chat.queue?.some((entry) => entry.id === id)) {
      // What a stopped task was told never runs. A paused one keeps it, and its chat can be holding
      // it for the person, or only until a retry lets it go on.
      if (kind === "pause") return !!chat.queuePaused && attempt >= 5;
      await ask({ kind: "queue-remove", ...at });
    }
    // Once its own turn is over, what the chat does now is the person's.
    const ended = await ask({ kind: "queue-completion", ...at });
    if (ended.status === "ok" && ended.queuedCompletion) return true;
    const { turnId, status } = find() ?? chat;
    // An older machine cannot tell, so there a settled chat is over.
    if (!active({ status })) return ended.status === "error";
    // A turn that is still starting cannot be interrupted yet. One that was can take a moment to
    // end, and the turn it stood in the way of comes next, so this looks again either way.
    if (turnId && !turnId.startsWith("pending:")) {
      const outcome = await ask({ kind: "interrupt", sessionId: chat.id, turnId });
      refused = outcome.status === "error" ? outcome.message : "";
    }
    return false;
  };
  // A new chat can take a while to open. A paused task waits less, so it can be resumed.
  for (let attempt = 0; attempt < tries[kind]; attempt++) {
    const rest: TeamTaskTurn[] = [];
    for (const turn of left) if (!(await over(turn, attempt))) rest.push(turn);
    left = rest;
    if (!left.length) return;
    await pause(attempt < 60 ? 300 : 2000);
  }
  if (refused) throw new Error(refused);
}
