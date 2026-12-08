import type { DaemonConnection } from "@concors/daemon-client";
import type { TeamAction, TeamOperation } from "@concors/api-client";
import type { AgentOperation, WorkspaceOperation, WorkspaceProject } from "@concors/protocol";
import { api } from "@/auth/api";

export function workspaceContext(project: WorkspaceProject) {
  return JSON.stringify({
    name: project.name,
    tabs: project.tabs.map((t) => ({
      id: t.id,
      name: t.name,
      panes: t.nodes
        .filter((n) => n.kind === "pane")
        .map((n) => ({ id: n.id, name: n.name, sessionId: n.sessionId })),
    })),
  }).slice(0, 5000);
}
export function actionLabel(op: TeamOperation) {
  switch (op.kind) {
    case "create_tab":
      return "Create tab · " + op.name;
    case "rename_tab":
      return "Rename tab · " + op.name;
    case "split_pane":
      return "Split pane · " + op.axis;
    case "start_session":
      return "Start " + op.provider + " · " + op.name;
    case "follow_up":
      return "Send a follow-up";
    case "interrupt_session":
      return "Interrupt the running turn";
    case "merge_pr":
      return "Merge " + op.repository + " #" + op.number + " at " + op.sha.slice(0, 8);
    case "review_pr":
      return "Review " + op.repository + " #" + op.number;
  }
}
export async function runPersonalAction(action: TeamAction, machine: string, c: DaemonConnection) {
  const workspace = c.workspace;
  const project = workspace?.projects.find((p) => p.id === action.project);
  if (c.state.status !== "ready" || !workspace || !project || action.machine !== machine)
    throw new Error("Open the machine and workspace selected when you sent this request.");
  const epoch = workspace.epoch;
  const current = () => {
    const p = c.workspace?.projects.find((p) => p.id === project.id);
    if (!p || c.workspace?.epoch !== epoch || c.state.status !== "ready")
      throw new Error("The workspace connection changed.");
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
    return result.outcome.conversation.agent;
  };
  const { operation: op } = await api.teamAction(action.id, machine, project.id, "claimed");
  let detail = "";
  try {
    const target = { projectId: project.id, expectedVersion: current().version };
    if (op.kind === "create_tab" || op.kind === "start_session") {
      const tabId = crypto.randomUUID(),
        paneId = crypto.randomUUID();
      await edit({ kind: "tab.create", ...target, tabId, paneId, name: op.name, profile: "chat" });
      if (op.kind === "start_session") {
        const started = await agent({
          kind: "start",
          epoch,
          ...target,
          expectedVersion: current().version,
          tabId,
          paneId,
          provider: op.provider,
        });
        await agent({ kind: "queue-add", sessionId: started.id, text: op.instruction });
      }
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
    } else if (op.kind === "review_pr" || op.kind === "merge_pr") {
      current();
      const result = await c.requestPullRequests(
        op.kind === "review_pr"
          ? {
              kind: "detail",
              epoch,
              projectId: project.id,
              repository: op.repository,
              number: op.number,
            }
          : {
              kind: "merge",
              epoch,
              projectId: project.id,
              repository: op.repository,
              number: op.number,
              method: "squash",
              expectedHeadSha: op.sha,
            },
        crypto.randomUUID(),
      );
      const out = result.outcome;
      if (out.status === "detail" || out.status === "updated") {
        detail =
          out.detail.title +
          " · " +
          out.detail.state +
          " · " +
          out.detail.review +
          " · " +
          out.detail.headSha +
          "\n" +
          out.detail.body;
      } else throw new Error("message" in out ? out.message : "Unexpected pull request response");
    } else {
      const session = c.agents.find(
        (a) => a.id === op.sessionId && a.projectId === project.id && !a.supervisor,
      );
      if (!session) throw new Error("This chat does not belong to the selected workspace.");
      if (op.kind === "follow_up")
        await agent({ kind: "queue-add", sessionId: session.id, text: op.instruction });
      else if (session.turnId)
        await agent({ kind: "interrupt", sessionId: session.id, turnId: session.turnId });
      else throw new Error("This session has no running turn.");
    }
  } catch (error) {
    await api.teamAction(action.id, machine, project.id, "failed");
    throw error;
  }
  await api.teamAction(action.id, machine, project.id, "done");
  return detail || "Completed on " + project.name;
}
