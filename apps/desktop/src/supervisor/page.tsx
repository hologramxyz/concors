import type { WorkspaceSnapshot } from "@concors/protocol";
import { SupervisorChat } from "./supervisor-chat";
import { useStatusOnOpen } from "./use-status-on-open";
import type { SupervisorSession } from "./use-supervisor";

/**
 * The Supervisor on a phone: a sheet over Overview, rising from its button, with the chat and its
 * bottom composer under the header's avatar and name.
 */
export function SupervisorPage({
  workspace,
  connected,
  session,
  onOpenAgent,
  onOpenProject,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  session: SupervisorSession;
  onOpenAgent: (id: string) => void;
  /** Brings up a workspace, where a file the Supervisor links to opens. */
  onOpenProject: (projectId: string) => void;
}) {
  // Rising over Overview, it shows what changed since the person last looked, once.
  useStatusOnOpen(true);
  return (
    <div
      data-supervisor-sheet=""
      className="mobile-supervisor-sheet relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <SupervisorChat
        workspace={workspace}
        connected={connected}
        session={session}
        onOpenAgent={onOpenAgent}
        onOpenProject={onOpenProject}
      />
    </div>
  );
}
