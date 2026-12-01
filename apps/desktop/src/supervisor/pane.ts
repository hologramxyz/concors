import type { LayoutNode, WorkspaceProject, WorkspaceSnapshot } from "@concors/protocol";

type Supervisors = Pick<WorkspaceSnapshot, "supervisor" | "bots">;

/** A bot's container, or the original Supervisor's when `botId` is null or unknown. */
export function supervisorProject(
  workspace: Supervisors | null | undefined,
  botId: string | null = null,
): WorkspaceProject | undefined {
  return (botId && workspace?.bots?.find((bot) => bot.id === botId)) || workspace?.supervisor;
}

/** The pane showing a Supervisor's chat: the only one in the only tab of its own project. */
export function supervisorPane(
  workspace: Supervisors | null | undefined,
  botId: string | null = null,
): Extract<LayoutNode, { kind: "pane" }> | undefined {
  const pane = supervisorProject(workspace, botId)?.tabs[0]?.nodes.find(
    (node) => node.kind === "pane",
  );
  return pane?.kind === "pane" ? pane : undefined;
}

/** The bot a Supervisor chat belongs to, by its container; null for the original Supervisor. */
export function botOf(workspace: Supervisors | null | undefined, projectId: string) {
  return workspace?.bots?.find((bot) => bot.id === projectId) ?? null;
}

/** A Supervisor's name by its container's ID: "Supervisor" for the original. */
export function botName(
  workspace: Pick<WorkspaceSnapshot, "supervisor" | "bots"> | null,
  id: string,
): string {
  return id === workspace?.supervisor?.id
    ? "Supervisor"
    : (workspace?.bots?.find((bot) => bot.id === id)?.name ?? "Supervisor");
}
