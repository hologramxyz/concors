import { randomUUID } from "node:crypto";
import {
  watchText,
  isPersonalBotChat,
  type WatchRequest,
  type WatchResult,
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
  if (op.kind === "snapshot" && !store.hasWatchGrant(op.grantId, target))
    throw new WatchError("This chat is no longer shared.");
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

  const turns = [];
  // Stream the query and reject oversized histories before creating a card. Never publish
  // partial history or silently fall back to unrestricted agent history.
  let bytes = 0;
  for (const row of store.watchMessages(agent.id)) {
    const text = watchText(row.text);
    if (!text) continue;
    const turn = { role: row.role, text };
    bytes += Buffer.byteLength(JSON.stringify(turn)) + 1;
    if (bytes > 1024 * 1024 - 2048 || turns.length >= 10_000)
      throw new WatchError("This chat is too long to share.");
    turns.push(turn);
  }
  if (op.kind === "grant") {
    const grantId = randomUUID();
    store.addWatchGrant(grantId, target);
    return { kind: "granted", grantId };
  }
  // Agent revisions can stay unchanged while the last answer streams.
  return { kind: "snapshot", snapshot: { status: agent.status, revision: Date.now(), turns } };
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
