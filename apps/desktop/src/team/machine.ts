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
      return "Merge " + op.repository + " #" + op.number;
    case "read_session":
      return "Read recent session replies";
    case "inspect_pr":
      return "Inspect " + op.repository + " #" + op.number;
    case "review_pr":
      return "Review " + op.repository + " #" + op.number;
  }
}
/**
 * Work that instructs a coding agent, reviews, merges or interrupts runs only when the person who
 * asked presses Run: a shared bot's job is written by its owner, and earlier messages in a room
 * are anyone's, so neither may set what a coding agent on someone's own machine is told. Laying
 * out tabs and reading are harmless and run on their own.
 */
export function needsConfirmation(op: TeamOperation) {
  return (
    op.kind === "start_session" ||
    op.kind === "follow_up" ||
    op.kind === "review_pr" ||
    op.kind === "merge_pr" ||
    op.kind === "interrupt_session"
  );
}
/** The pull request as the requester's machine sees it now, to confirm a merge against. */
export async function inspectPullRequest(action: TeamAction, c: DaemonConnection) {
  const op = action.operation;
  const workspace = c.workspace;
  if (op.kind !== "merge_pr" || !workspace) throw new Error("Nothing to merge here.");
  const { outcome } = await c.requestPullRequests(
    {
      kind: "detail",
      epoch: workspace.epoch,
      projectId: action.project,
      repository: op.repository,
      number: op.number,
    },
    crypto.randomUUID(),
  );
  if (outcome.status !== "detail")
    throw new Error("message" in outcome ? outcome.message : "Pull request unavailable");
  return outcome.detail;
}
export async function runPersonalAction(
  action: TeamAction,
  machine: string,
  c: DaemonConnection,
  /** For a merge: the head commit the requester confirmed. */
  confirmedSha?: string,
) {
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
    return result.outcome.conversation;
  };
  const { operation: op } = await api.teamAction(action.id, machine, project.id, "claimed");
  let detail = "";
  try {
    const target = { projectId: project.id, expectedVersion: current().version };
    const createTab = async (name: string) => {
      const tabId = crypto.randomUUID(),
        paneId = crypto.randomUUID();
      await edit({ kind: "tab.create", ...target, tabId, paneId, name, profile: "chat" });
      return { tabId, paneId };
    };
    const start = async (name: string, provider: "codex" | "claude", text: string) => {
      const place = await createTab(name);
      const started = await agent({
        kind: "start",
        epoch,
        ...target,
        expectedVersion: current().version,
        ...place,
        provider,
      });
      await agent({ kind: "queue-add", sessionId: started.agent.id, text });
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
    } else if (op.kind === "review_pr" || op.kind === "inspect_pr" || op.kind === "merge_pr") {
      const pr = { epoch, projectId: project.id, repository: op.repository, number: op.number };
      const { outcome } = await c.requestPullRequests(
        { kind: "detail", ...pr },
        crypto.randomUUID(),
      );
      if (outcome.status !== "detail")
        throw new Error("message" in outcome ? outcome.message : "Pull request unavailable");
      const info = outcome.detail;
      if (op.kind === "merge_pr") {
        const method = info.mergeMethods[0];
        // Only what the requester saw and confirmed merges, and only if it is still the head and
        // matches any commit the bot named.
        const sha = confirmedSha;
        if (!method || !sha || (op.sha && op.sha !== sha) || info.headSha !== sha)
          throw new Error("The pull request changed. Review it again before merging.");
        current();
        const { outcome: merged } = await c.requestPullRequests(
          { kind: "merge", ...pr, method, expectedHeadSha: sha },
          crypto.randomUUID(),
        );
        if (merged.status !== "updated")
          throw new Error("message" in merged ? merged.message : "Merge was not confirmed.");
        detail = "Merged " + op.repository + " #" + op.number;
      } else if (op.kind === "review_pr") {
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
        (a) => a.id === op.sessionId && a.projectId === project.id && !a.supervisor,
      );
      if (!session) throw new Error("This chat does not belong to the selected workspace.");
      if (op.kind === "follow_up")
        await agent({ kind: "queue-add", sessionId: session.id, text: op.instruction });
      else if (op.kind === "read_session") {
        const transcript = await agent({ kind: "read", sessionId: session.id });
        detail =
          transcript.items
            .filter((i) => i.kind === "assistant" && i.text)
            .slice(-3)
            .map((i) => i.text)
            .join("\n\n")
            .slice(-8000) || "No agent replies yet.";
      } else if (session.turnId)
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
