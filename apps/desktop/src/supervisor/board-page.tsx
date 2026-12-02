import { useContext } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { CompactLayoutContext } from "@/components/compact-layout";
import { WorkspaceImageContext, useWorkspaceImages } from "@/workspace/use-project-icons";
import { OverviewBoard } from "./overview";
import { useAskSupervisor } from "./use-ask-supervisor";

/**
 * Overview as a page in the main area, opened from the sidebar's Overview row. Asking Supervisor
 * about an approval drafts the question in Supervisor's message, then opens Supervisor with it
 * focused, since the question is sent from there.
 */
export function OverviewPage({
  workspace,
  connected,
  onOpenAgent,
  onOpenSupervisor,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  onOpenAgent: (sessionId: string) => void;
  onOpenSupervisor: () => void;
}) {
  const compact = useContext(CompactLayoutContext);
  const workspaceImages = useWorkspaceImages(workspace);
  const { ask, canAsk, focusComposer } = useAskSupervisor(workspace, connected);
  return (
    <WorkspaceImageContext value={workspaceImages}>
      <OverviewBoard
        workspace={workspace}
        compact={compact}
        onOpenAgent={onOpenAgent}
        onAskSupervisor={
          canAsk
            ? (agent, request) => {
                ask(agent, request);
                onOpenSupervisor();
                // Supervisor's chat mounts over the next frames; its message takes focus once it
                // is there, and a phone focuses its native field itself.
                let frames = 0;
                const focus = () => {
                  if (!focusComposer() && ++frames < 120) requestAnimationFrame(focus);
                };
                if (!compact) requestAnimationFrame(focus);
              }
            : null
        }
      />
    </WorkspaceImageContext>
  );
}
