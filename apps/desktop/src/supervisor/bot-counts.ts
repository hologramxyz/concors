import type { WorkspaceSnapshot } from "@concors/protocol";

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
