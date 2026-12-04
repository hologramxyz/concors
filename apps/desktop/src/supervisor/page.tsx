import { useState } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { BotHeader } from "./bot-header";
import { useNeedsYouRows } from "./needs-you-rows";
import { SupervisorChat } from "./supervisor-chat";
import type { SupervisorSession } from "./use-supervisor";

/**
 * The Supervisor's chat on a phone, full height: its avatar floating at the top with its name and
 * what waits on the person, over the chat and its bottom composer.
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
  const waiting = useNeedsYouRows(workspace);
  const [headerHeight, setHeaderHeight] = useState(0);
  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <BotHeader
        workspace={workspace}
        count={waiting.length}
        working={session.working}
        open={false}
        onHeight={setHeaderHeight}
        onNeedsYou={undefined}
      />
      <SupervisorChat
        workspace={workspace}
        connected={connected}
        session={session}
        onOpenAgent={onOpenAgent}
        onOpenProject={onOpenProject}
        topInset={headerHeight}
      />
    </div>
  );
}
