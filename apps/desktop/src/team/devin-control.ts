/**
 * Runs what a connected Devin bot asked of this machine's chats. The server hands a request only
 * to the bot's owner, and only while they have chat access on. Any project on this machine may be
 * named. This checks here that the chat lives in the project named, and never offers Supervisor's
 * or a personal bot's chats. It can list, read, message and start chats. It cannot answer
 * approvals, change settings or delete, and a chat it starts is a normal chat owned by that bot.
 */
import { chatName } from "@/agents/chat-actions";
import { ApiError, type ControlClaim, type ControlOperation } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import {
  TEAM_DISCOVERY_CAPABILITY,
  isPersonalBotChat,
  parseAgentCommand,
  type AgentOperation,
} from "@concors/protocol";
import { api } from "@/auth/api";

type Connection = Pick<
  DaemonConnection,
  "state" | "workspace" | "agents" | "requestAgent" | "executeWorkspace" | "requestSupervisor"
>;

/** The chats a bot may see: the project's own, never Supervisor's or a personal bot's. */
const chats = (c: Connection, projectId: string) =>
  c.agents.filter((a) => a.projectId === projectId && !a.supervisor && !isPersonalBotChat(a));

/** Said with every project list: one machine answers, and the bot cannot tell otherwise. */
export const ONE_MACHINE =
  "Only the machine the owner has open in Concors is listed. Their other machines may hold more projects; ask the owner to open one to work there.";

export async function runControl(claim: ControlClaim, userId: string, c: Connection, machine = "") {
  const workspace = c.workspace;
  if (c.state.status !== "ready" || !workspace) throw new Error("The machine is not connected.");
  const shared = workspace.projects;
  const op = claim.operation;
  // A message that reads as a command would run it: /clear resets a chat. Only words go through.
  if ("text" in op && parseAgentCommand(op.text))
    throw new Error("Commands cannot be sent. Write the instruction in words.");
  if (op.kind === "workspaces")
    return JSON.stringify({
      machine,
      note: ONE_MACHINE,
      workspaces: shared.map(({ id, name }) => ({ id, name })),
    });
  const project = shared.find((p) => p.id === op.projectId);
  if (!project) throw new Error("That project is not on this machine.");
  const epoch = workspace.epoch;
  const current = () => {
    const p = c.workspace?.projects.find((p) => p.id === project.id);
    if (!p || c.workspace?.epoch !== epoch || c.state.status !== "ready")
      throw new Error("The project connection changed.");
    return p;
  };
  const agent = async (operation: AgentOperation) => {
    current();
    const result = await c.requestAgent(operation, crypto.randomUUID());
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
    return result.outcome.conversation;
  };
  if (op.kind === "sessions") {
    if (c.state.daemon.capabilities?.includes(TEAM_DISCOVERY_CAPABILITY)) {
      const { outcome } = await c.requestSupervisor(
        { kind: "team-discovery", operation: op },
        crypto.randomUUID(),
      );
      if (outcome.status === "error") throw new Error(outcome.message);
      if (outcome.discovery) return outcome.discovery;
    }
    // An older daemon: names only, as the sidebar shows them, with the same paging.
    const query = op.query?.trim().toLowerCase() ?? "";
    const rows = chats(c, project.id)
      .map((a) => ({ id: a.id, name: chatName(a), status: a.status, provider: a.provider }))
      .filter((a) => a.name.toLowerCase().includes(query));
    return JSON.stringify({
      sessions: rows.slice(op.offset, op.offset + 40),
      nextOffset: op.offset + 40 < rows.length ? op.offset + 40 : null,
    });
  }
  if (op.kind === "start") {
    const tabId = crypto.randomUUID();
    const paneId = crypto.randomUUID();
    const target = { projectId: project.id, tabId, paneId };
    const made = await c.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch,
      operation: {
        kind: "tab.create",
        ...target,
        expectedVersion: current().version,
        name: op.name,
        profile: "chat",
      },
    });
    if (made.outcome.status === "rejected") throw new Error(made.outcome.message);
    const started = await agent({
      kind: "start",
      epoch,
      ...target,
      expectedVersion: current().version,
      provider: op.provider,
      // The bot is the chat's owner, as for any chat a bot starts.
      botStart: { actionId: claim.id, teamId: claim.bot.teamId, userId, botId: claim.bot.id },
    }).catch(async (error: unknown) => {
      // No chat came of it, so the tab made for it goes too.
      await c
        .executeWorkspace({
          type: "workspace.command",
          commandId: crypto.randomUUID(),
          epoch,
          operation: {
            kind: "tab.close",
            projectId: project.id,
            tabId,
            expectedVersion: current().version,
          },
        })
        .catch(() => undefined);
      throw error;
    });
    await agent({ kind: "queue-add", sessionId: started.agent.id, text: op.text });
    return JSON.stringify({ sessionId: started.agent.id, name: op.name, project: project.name });
  }
  const session = chats(c, project.id).find((a) => a.id === op.sessionId);
  if (!session) throw new Error("This chat is not in that project.");
  if (op.kind === "send") {
    await agent({ kind: "queue-add", sessionId: session.id, text: op.text });
    return JSON.stringify({ sessionId: session.id, queued: true, status: session.status });
  }
  // A page is mostly tool steps after a long run, so look a few pages back for three replies.
  const replies: string[] = [];
  let before: number | undefined;
  for (let page = 0; page < 4 && replies.length < 3; page++) {
    const transcript = await agent({
      kind: "read",
      sessionId: session.id,
      ...(before === undefined ? {} : { before }),
    });
    replies.unshift(
      ...transcript.items
        .filter((i) => i.kind === "assistant" && i.text)
        .map((i) => ("text" in i ? i.text : "")),
    );
    before = transcript.items[0]?.position;
    if (!transcript.hasMore || before === undefined) break;
  }
  return JSON.stringify({
    sessionId: session.id,
    name: session.name,
    status: session.status,
    replies: replies.slice(-3).join("\n\n").slice(-8000),
  });
}

/**
 * Whether this machine is the one to take a request: it has the project named. A request that
 * names none, the project list, is for the machine the person has open, not one connected in the
 * background.
 */
export const takes = (
  operation: ControlOperation,
  projects: readonly { id: string }[],
  selected = true,
) => ("projectId" in operation ? projects.some((p) => p.id === operation.projectId) : selected);

// Shorter than the server waits for an answer, so the first request after access starts is
// still picked up.
const QUIET_MS = 10_000;
const ACTIVE_MS = 2_000;

/**
 * Checks for requests while this app is open on the machine, often only while one of the owner's
 * Devin bots has chat access on. A request for a project on another machine is left for the app
 * open there. Each request is claimed before it runs, so two open apps never both run it.
 */
export function watchControl(userId: string, machine: string, c: Connection, selected = true) {
  const seen = new Set<string>();
  // One at a time: two starts in a project would both build on the same project version.
  let queue = Promise.resolve();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async (id: string) => {
    let claim: ControlClaim;
    try {
      claim = await api.claimControlAction(id);
      // Access may have been cut off between the claim and now. The server says so here, before
      // anything runs.
      await api.beginControlAction(id);
    } catch {
      return;
    }
    try {
      await api.settleControlAction(id, "done", await runControl(claim, userId, c, machine));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "The request failed.";
      await api.settleControlAction(id, "failed", reason.slice(0, 500)).catch(() => undefined);
    }
  };
  const tick = async () => {
    let active = false;
    try {
      const daemonId = c.state.status === "ready" ? c.workspace?.machineId : undefined;
      if (daemonId) {
        const pending = await api.controlActions(machine, daemonId);
        active = pending.active;
        for (const { id, operation } of pending.actions) {
          if (seen.has(id) || !takes(operation, c.workspace?.projects ?? [], selected)) continue;
          seen.add(id);
          queue = queue.then(() => run(id));
        }
      }
    } catch {
      // Offline or signed out. The next check tries again.
    }
    if (!stopped) timer = setTimeout(() => void tick(), active ? ACTIVE_MS : QUIET_MS);
  };
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/**
 * What Bot settings says when a change to chat access fails. A refusal carries the server's own
 * reason (the bot is in a channel; the phone cannot change it), which the owner needs in order to
 * act. Anything else gets the caller's line.
 */
export const controlFailure = (error: unknown, fallback: string) =>
  error instanceof ApiError &&
  error.message &&
  (error.status === 409 || error.code === "MOBILE_FEATURE_UNAVAILABLE")
    ? error.message
    : fallback;
