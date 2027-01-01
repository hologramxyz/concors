import type { DaemonConnection } from "@concors/daemon-client";
import {
  ApiError,
  ApiNetworkError,
  type TeamAction,
  type TeamOperation,
} from "@concors/api-client";
import {
  TEAM_DISCOVERY_CAPABILITY,
  QUEUED_COMPLETION_CAPABILITY,
  START_IN_NEW_TAB_CAPABILITY,
  isPersonalBotChat,
  type AgentOperation,
  type MergeMethod,
  type WorkspaceOperation,
} from "@concors/protocol";
import { api } from "@/auth/api";
import { reportAction } from "./reports";
import { trackSessionCompletion } from "./session-completions";

/** Discovery is addressed to the exact daemon, even when several computers call themselves
 * "local". Only its directory, never the Supervisor conversation or credentials, goes back. */
async function discover(
  action: TeamAction,
  machine: string,
  c: DaemonConnection,
  onClaim?: () => void,
) {
  if (c.workspace?.machineId !== action.project) throw new Error("The selected machine changed.");
  // This short-lived lookup has no card to retry from. Only retry the atomic claim once.
  const claim = () => api.teamAction(action.id, machine, action.project, "claimed");
  const { operation: op } = await claim().catch((error: unknown) => {
    if (!(error instanceof ApiNetworkError || (error instanceof ApiError && error.status >= 500)))
      throw error;
    if (c.state.status !== "ready" || c.workspace?.machineId !== action.project) throw error;
    return claim();
  });
  onClaim?.();
  let result: string;
  try {
    if (
      op.kind !== "concors_control" ||
      c.state.status !== "ready" ||
      c.workspace?.machineId !== action.project
    )
      throw new Error("The project connection changed.");
    if (c.state.daemon.capabilities?.includes(TEAM_DISCOVERY_CAPABILITY)) {
      const { outcome } = await c.requestSupervisor(
        { kind: "team-discovery", operation: op.operation },
        crypto.randomUUID(),
      );
      if (outcome.status === "error") throw new Error(outcome.message);
      if (!outcome.discovery) throw new Error("Missing discovery result.");
      result = outcome.discovery;
    } else {
      // Previous daemons already send the open projects. A saved-chat search needs the update.
      if (op.operation.kind !== "workspaces")
        throw new Error("Update this machine to search its chats and layouts.");
      result = JSON.stringify({
        workspaces: c.workspace.projects.map(({ id, name }) => ({ id, name })),
      });
    }
  } catch (error) {
    await api.teamAction(
      action.id,
      machine,
      action.project,
      "failed",
      error instanceof Error ? error.message.slice(0, 500) : "Discovery failed.",
    );
    throw error;
  }
  await api.teamAction(action.id, machine, action.project, "done", result);
  // A live lookup has no result card. Keep the private directory out of the UI outcome cache.
  return "Lookup complete";
}

export type Approval =
  | "manual"
  | {
      repository: string;
      number: number;
      method: MergeMethod;
      expectedHeadSha: string;
    };

function checkApproval(op: TeamOperation, approval?: Approval) {
  if (op.kind !== "merge_pr" && typeof approval !== "object") return;
  if (
    op.kind !== "merge_pr" ||
    typeof approval !== "object" ||
    op.repository !== approval.repository ||
    op.number !== approval.number
  )
    throw new Error("Review this pull request before merging.");
  if (op.sha && op.sha !== approval.expectedHeadSha)
    throw new Error("The pull request changed after the bot looked at it.");
}

/**
 * Runs what a bot asked of the requester's own machine, with their accounts. The server hands it
 * only to them and only one of their apps can claim it, so it runs once, on its own. What a read
 * returns goes back to the agent, which answers from it; nothing else that runs is reported.
 */
export async function runPersonalAction(
  action: TeamAction,
  machine: string,
  c: DaemonConnection,
  approval?: Approval,
  onClaim?: () => void,
) {
  const workspace = c.workspace;
  if (c.state.status !== "ready" || !workspace || action.machine !== machine)
    throw new Error("Open the machine you sent this request from.");
  checkApproval(action.operation, approval);
  if (action.operation.kind === "concors_control") return discover(action, machine, c, onClaim);
  const project = workspace.projects.find((p) => p.id === action.project);
  if (!project) throw new Error("Open the project for this request.");
  const epoch = workspace.epoch;
  const current = () => {
    const p = c.workspace?.projects.find((p) => p.id === project.id);
    if (!p || c.workspace?.epoch !== epoch || c.state.status !== "ready")
      throw new Error("The project connection changed.");
    return p;
  };
  const edit = async (operation: WorkspaceOperation) => {
    current();
    const result = await c.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch,
      operation,
    });
    if (result.outcome.status === "rejected") throw new Error(result.outcome.message);
  };
  const agent = async (operation: AgentOperation) => {
    current();
    const result = await c.requestAgent(operation, crypto.randomUUID());
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
    return result.outcome.conversation;
  };
  const {
    operation: op,
    bindSession,
    jobId,
    teamId,
    userId,
    botId,
    roomId,
  } = await api.teamAction(action.id, machine, project.id, approval ? "manual" : "claimed");
  onClaim?.();
  let detail = "";
  let boundSession: string | undefined;
  try {
    // The server returns the operation it actually claimed. Keep confirmation bound to its target.
    checkApproval(op, approval);
    if (op.kind === "concors_control") throw new Error("Unexpected discovery request.");
    const target = { projectId: project.id, expectedVersion: current().version };
    const queue = async (sessionId: string, text: string) => {
      if (bindSession) boundSession = sessionId;
      current();
      const track =
        userId &&
        c.state.status === "ready" &&
        c.state.daemon.capabilities?.includes(QUEUED_COMPLETION_CAPABILITY);
      if (!track || !userId) {
        // The queued entry takes the action's ID, which is how it is found if the bot loses the chat.
        const { outcome } = await c.requestAgent({ kind: "queue-add", sessionId, text }, action.id);
        if (outcome.status === "error") throw new Error(outcome.message);
        return;
      }
      const cancel = trackSessionCompletion(userId, action, workspace.machineId, sessionId);
      const { outcome } = await c.requestAgent(
        { kind: "queue-add", sessionId, text, trackCompletion: true },
        action.id,
      );
      if (outcome.status === "error") {
        cancel();
        throw new Error(outcome.message);
      }
    };
    const createTab = async (name: string) => {
      const tabId = crypto.randomUUID(),
        paneId = crypto.randomUUID();
      await edit({ kind: "tab.create", ...target, tabId, paneId, name, profile: "chat" });
      return { tabId, paneId };
    };
    const start = async (name: string, provider: "codex" | "claude", text: string) => {
      // One step where the machine takes it: a tab opened first is empty until the chat starts,
      // and another window showing this project starts its own chat in an empty tab.
      const together =
        c.state.status === "ready" &&
        c.state.daemon.capabilities?.includes(START_IN_NEW_TAB_CAPABILITY);
      const place = together
        ? { tabId: crypto.randomUUID(), paneId: crypto.randomUUID(), newTab: { name } }
        : await createTab(name);
      const started = await agent({
        kind: "start",
        epoch,
        ...target,
        expectedVersion: current().version,
        ...place,
        provider,
        ...(op.kind === "start_session" && teamId && userId && botId
          ? {
              botStart: {
                actionId: action.id,
                ...(jobId ? { jobId } : {}),
                teamId,
                userId,
                botId,
                ...(roomId ? { roomId } : {}),
              },
            }
          : {}),
      });
      if (teamId && userId) c.bindTeamBoard(started.agent.id, teamId, userId);
      await queue(started.agent.id, text);
      return "Started " + name + " in " + project.name;
    };
    if (op.kind === "create_tab") {
      await createTab(op.name);
    } else if (op.kind === "start_session") {
      detail = await start(op.name, op.provider, op.instruction);
    } else if (op.kind === "split_pane") {
      await edit({
        kind: "pane.split",
        ...target,
        tabId: op.tabId,
        paneId: op.paneId,
        newPaneId: crypto.randomUUID(),
        splitId: crypto.randomUUID(),
        axis: op.axis,
        profile: "chat",
      });
    } else if (op.kind === "rename_tab") {
      await edit({ kind: "tab.rename", ...target, tabId: op.tabId, name: op.name });
    } else if (op.kind === "merge_pr") {
      if (typeof approval !== "object") throw new Error("Confirm the merge first.");
      // GitHub rejects a push after confirmation, even while this action waits in the queue.
      const { outcome } = await c.requestPullRequests(
        { kind: "merge", epoch, projectId: project.id, ...approval },
        crypto.randomUUID(),
      );
      if (outcome.status !== "updated")
        throw new Error("message" in outcome ? outcome.message : "Merge was not confirmed.");
      detail = "Merged " + op.repository + " #" + op.number;
    } else if (op.kind === "review_pr" || op.kind === "inspect_pr") {
      const pr = { epoch, projectId: project.id, repository: op.repository, number: op.number };
      const { outcome } = await c.requestPullRequests(
        { kind: "detail", ...pr },
        crypto.randomUUID(),
      );
      if (outcome.status !== "detail")
        throw new Error("message" in outcome ? outcome.message : "Pull request unavailable");
      const info = outcome.detail;
      if (op.kind === "review_pr") {
        detail = await start(
          "Review PR #" + op.number,
          op.provider,
          "Review the changes in https://github.com/" +
            op.repository +
            "/pull/" +
            op.number +
            " at commit " +
            info.headSha +
            ". Report findings in this session.",
        );
      } else {
        detail = [info.title, info.state, info.review, info.headSha, info.body].join("\n");
      }
    } else {
      const session = c.agents.find(
        (a) =>
          a.id === op.sessionId &&
          a.projectId === project.id &&
          !a.supervisor &&
          !isPersonalBotChat(a),
      );
      if (!session) throw new Error("This chat does not belong to the selected project.");
      if (op.kind === "follow_up") {
        await queue(session.id, op.instruction);
        // A stopped turn holds its queue for the person. Asking to go on is their answer, unless
        // they left something of their own waiting there.
        if (["failed", "interrupted"].includes(session.status) && !session.queue?.length)
          await agent({ kind: "queue-pause", sessionId: session.id, paused: false });
      } else if (op.kind === "read_session") {
        const transcript = await agent({ kind: "read", sessionId: session.id });
        // A missing answer cannot tell a bot whether the user has a pending decision.
        // Return the latest state separately, and never forward a provider login prompt.
        const latest = c.agents.find((a) => a.id === session.id && a.projectId === project.id);
        if (!latest) throw new Error("This chat is no longer available.");
        const status = latest.pending?.length ? "needs_input" : latest.status;
        const replies = transcript.items
          .filter((i) => i.kind === "assistant" && i.text)
          .slice(-3)
          .map((i) => i.text)
          .join("\n\n");
        const text = /\/login\b|not signed in|authentication required/i.test(replies)
          ? "The session owner needs to sign in again."
          : status === "failed"
            ? "The owner can review the failure in the original chat."
            : replies.slice(-7800) || "No agent replies yet.";
        detail = "Session status: " + status + "\n" + text;
      } else if (session.turnId)
        await agent({ kind: "interrupt", sessionId: session.id, turnId: session.turnId });
      else throw new Error("This session has no running turn.");
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : "It could not be read.";
    await reportAction(action, userId, "failed", reads(op) ? reason.slice(0, 8000) : undefined);
    throw error;
  }
  await reportAction(
    action,
    userId,
    "done",
    reads(op) ? detail.slice(0, 8000) : undefined,
    boundSession,
  );
  return detail || "Completed on " + project.name;
}
const reads = (op: TeamOperation) => op.kind === "read_session" || op.kind === "inspect_pr";
/** What it asked for, in a few words. */
/**
 * What a request of your machine does, as a label and its subject (the thing it works on), so a
 * Work line can show the subject in the primary colour. Together they read as describeOperation.
 */
export function operationParts(op: TeamOperation): { label: string; subject: string } {
  const provider = (p: string) => (p === "claude" ? "Claude" : "Codex");
  switch (op.kind) {
    case "concors_control":
      return { label: "Find", subject: op.operation.kind };
    case "start_session":
      return { label: provider(op.provider) + " session", subject: "“" + op.name + "”" };
    case "follow_up":
      return { label: "Follow-up to a session", subject: "" };
    case "interrupt_session":
      return { label: "Stop a running turn", subject: "" };
    case "read_session":
      return { label: "Read a session", subject: "" };
    case "inspect_pr":
      return { label: "Look at", subject: op.repository + " #" + op.number };
    case "review_pr":
      return {
        label: provider(op.provider) + " review of",
        subject: op.repository + " #" + op.number,
      };
    case "merge_pr":
      return { label: "Merge", subject: op.repository + " #" + op.number };
    case "create_tab":
      return { label: "Tab", subject: "“" + op.name + "”" };
    case "rename_tab":
      return { label: "Rename a tab to", subject: "“" + op.name + "”" };
    case "split_pane":
      return { label: "Split a pane", subject: "" };
  }
}

export function describeOperation(op: TeamOperation) {
  const { label, subject } = operationParts(op);
  return subject ? label + " " + subject : label;
}
