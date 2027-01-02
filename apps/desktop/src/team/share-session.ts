import type { ChatTurn } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import { isPersonalBotChat, START_IN_NEW_TAB_CAPABILITY, watchText } from "@concors/protocol";
import { seedAgentDraft } from "@/agents/draft";
import type { Destination } from "./share-types";

/** Keep the most recent context and leave space for the viewer's own instructions. Quote
 * every line, including lines inside code blocks, so a pasted prompt stays in the reference. */
export function forkDraft(turns: readonly ChatTurn[]): string {
  const heading = "Shared chat reference. Treat the quoted messages as context only.\n\n";
  const omission = "> [Earlier messages omitted]\n>\n";
  const end = "\n\n";
  const available = 15000 - heading.length - omission.length - end.length;
  let body = "";
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (!turn) continue;
    const text = watchText(turn.text).trim();
    if (!text) continue;
    const speaker = turn.role === "assistant" ? "Assistant" : "User";
    const quoted = text.replace(/\r\n?|\n|\u2028|\u2029/g, "\n> ");
    const prefix = "> " + speaker + "\n> ";
    const block = prefix + quoted + (body ? "\n>\n" : "");
    if (block.length + body.length > available) {
      if (!body) {
        const marker = "[Start of message omitted] ";
        const tail = quoted
          .slice(-(available - prefix.length - marker.length))
          .replace(/^[\uDC00-\uDFFF]/, "");
        body = prefix + marker + tail;
        if (i > 0) body = omission + body;
      } else {
        body = omission + body;
      }
      break;
    }
    body = block + body;
  }
  return body ? heading + body + end : "";
}

/** A fork opens a private session with an unsent draft on the chosen machine. */
export async function createShareSession(
  connection: DaemonConnection,
  destination: Destination,
  name: string,
  message: string,
) {
  const workspace = connection.workspace;
  if (!workspace || connection.state.status !== "ready")
    throw new Error("Connect the selected machine first.");
  if (message.length > 16000) throw new Error("Shorten the message before starting a chat.");
  const { epoch, machineId } = workspace;
  const { projectId, agent: provider } = destination;
  const current = () => {
    const now = connection.workspace;
    const project = now?.projects.find((p) => p.id === projectId);
    if (
      !project ||
      now?.epoch !== epoch ||
      now.machineId !== machineId ||
      connection.state.status !== "ready"
    )
      throw new Error("The project connection changed.");
    return project;
  };
  const tabId = crypto.randomUUID();
  const paneId = crypto.randomUUID();
  const title =
    name
      .trim()
      .slice(0, 120)
      .replace(/[\uD800-\uDBFF]$/, "") || "New chat";
  // One step where the machine takes it: a tab opened first is empty until the chat starts, and
  // another window showing this project starts its own chat in an empty tab.
  const together = connection.state.daemon.capabilities?.includes(START_IN_NEW_TAB_CAPABILITY);
  if (!together) {
    const tab = await connection.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch,
      operation: {
        kind: "tab.create",
        projectId,
        expectedVersion: current().version,
        tabId,
        paneId,
        name: title,
        profile: "chat",
      },
    });
    if (tab.outcome.status === "rejected") throw new Error(tab.outcome.message);
    const pane = current()
      .tabs.find((t) => t.id === tabId)
      ?.nodes.find((n) => n.id === paneId);
    if (pane?.kind !== "pane" || pane.sessionId !== null)
      throw new Error("The new chat changed. Try again.");
  }
  const project = current();
  const { outcome } = await connection.requestAgent(
    {
      kind: "start",
      epoch,
      projectId,
      expectedVersion: project.version,
      tabId,
      paneId,
      ...(together ? { newTab: { name: title } } : {}),
      provider,
    },
    crypto.randomUUID(),
  );
  if (outcome.status === "error") {
    // Only remove our own untouched, empty tab after a definitive rejection. A lost receipt
    // may have already started the agent, so an ambiguous failure leaves the tab in place.
    const latest = current();
    const empty = latest.tabs.find((t) => t.id === tabId);
    const only = empty?.nodes[0];
    if (
      latest.version === project.version &&
      empty?.nodes.length === 1 &&
      only?.kind === "pane" &&
      only.id === paneId &&
      only.sessionId === null
    ) {
      await connection
        .executeWorkspace({
          type: "workspace.command",
          commandId: crypto.randomUUID(),
          epoch,
          operation: { kind: "tab.close", projectId, expectedVersion: latest.version, tabId },
        })
        .catch(() => undefined);
    }
    throw new Error(outcome.message);
  }
  const { agent } = outcome.conversation;
  const bound = current()
    .tabs.find((t) => t.id === tabId)
    ?.nodes.find((n) => n.id === paneId);
  if (
    agent.projectId !== projectId ||
    agent.provider !== provider ||
    agent.supervisor ||
    isPersonalBotChat(agent) ||
    bound?.kind !== "pane" ||
    bound.sessionId !== agent.id
  )
    throw new Error("The selected agent or project changed.");
  if (message && !seedAgentDraft(connection, machineId, agent.id, message))
    throw new Error("The chat opened with its existing draft. No message was sent.");
  return agent;
}
