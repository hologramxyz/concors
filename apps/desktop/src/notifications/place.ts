import { isDefaultTabName, type AgentInfo, type WorkspaceSnapshot } from "@concors/protocol";
import { agentPane } from "@/agents/visible-sessions";
import type { NoticePlace } from "./engine";

/** Name the workspace and any explicitly named tab. The notice already names the chat. */
export function noticePlace(
  workspace: Pick<WorkspaceSnapshot, "projects"> | null,
  agent: Pick<AgentInfo, "id" | "projectId">,
): NoticePlace {
  const pane = agentPane(workspace, agent.id);
  return {
    projectId: agent.projectId,
    workspace: workspace?.projects.find((p) => p.id === agent.projectId)?.name ?? "",
    tab: pane && !isDefaultTabName(pane.tab.name) ? pane.tab.name : "",
  };
}
