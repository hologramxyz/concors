import { randomUUID } from "node:crypto";
import {
  watchText,
  isPersonalBotChat,
  type WatchRequest,
  type WatchResult,
  type WatchStep,
} from "@concors/protocol";
import type { WorkspaceStore } from "../workspace/store.ts";

class WatchError extends Error {}

/** A grant authorizes a projection on the host's existing connection. No guest connects to
 * the machine, subscribes to its workspace, or sends a command through this protocol. */
function perform(store: WorkspaceStore, op: WatchRequest["operation"]): WatchResult["outcome"] {
  if (op.kind === "revoke") {
    store.removeWatchGrant(op.grantId);
    return { kind: "revoked" };
  }
  const target = op.target;
  const scope = op.kind === "snapshot" ? store.watchScope(op.grantId, target) : null;
  if (op.kind === "snapshot" && !scope) throw new WatchError("This chat is no longer shared.");
  const workspace = store.snapshot();
  const agent = store.agent(target.sessionId);
  if (
    workspace.machineId !== target.workspaceMachineId ||
    !workspace.projects.some((project) => project.id === target.projectId) ||
    agent.projectId !== target.projectId ||
    agent.supervisor ||
    isPersonalBotChat(agent) ||
    (agent.botStart &&
      (agent.botStart.teamId !== target.teamId ||
        agent.botStart.userId !== target.hostId ||
        agent.botStart.roomId !== target.roomId))
  )
    throw new WatchError("This chat is unavailable for sharing.");

  const includeActivity = !!op.activity && (op.kind === "grant" || scope === "activity");
  const activity: WatchStep[] = [];
  const turns: { role: "user" | "assistant"; text: string }[] = [];
  // Bound the entire snapshot, including tool steps, before granting access.
  let bytes = 0;
  for (const row of store.watchMessages(agent.id, includeActivity)) {
    if (row.role === "tool") {
      const step = { ...row.step, after: turns.length };
      activity.push(step);
      bytes += Buffer.byteLength(JSON.stringify(step)) + 1;
    } else {
      const text = watchText(row.text);
      if (!text) continue;
      const turn = { role: row.role, text };
      turns.push(turn);
      bytes += Buffer.byteLength(JSON.stringify(turn)) + 1;
    }
    if (bytes > 1024 * 1024 - 2048 || turns.length > 10_000 || activity.length > 10_000)
      throw new WatchError("This chat is too long to share.");
  }
  if (op.kind === "grant") {
    const grantId = randomUUID();
    store.addWatchGrant(grantId, target, includeActivity);
    return { kind: "granted", grantId };
  }
  // Agent revisions can stay unchanged while the last answer streams.
  return {
    kind: "snapshot",
    snapshot: {
      status: agent.status,
      revision: Date.now(),
      turns,
      ...(includeActivity && { activity }),
    },
  };
}

export function watchRequest(store: WorkspaceStore, request: WatchRequest): WatchResult {
  const { requestId } = request;
  try {
    return { type: "watch.result", requestId, outcome: perform(store, request.operation) };
  } catch (error) {
    return {
      type: "watch.result",
      requestId,
      outcome: {
        kind: "error",
        message: error instanceof WatchError ? error.message : "Cannot share this chat.",
      },
    };
  }
}
