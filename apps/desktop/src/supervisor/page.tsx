import { useContext, useEffect, useMemo, useState } from "react";
import { SUPERVISOR_CAPABILITY, type WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { ChatPane } from "@/agents/chat";
import { AgentStartedContext } from "@/agents/context";
import { Button } from "@/components/ui/button";
import { WorkspaceFileLinks } from "@/files/provider";
import { WorkspaceImageContext, useWorkspaceImages } from "@/workspace/use-project-icons";
import { SessionLinkContext } from "./session-link";
import { useAgents } from "@/agents/context";
import { OpenBoardButton, SupervisorOverview } from "./overview";
import { OverviewDock } from "./overview-dock";
import { closedChatIds } from "@/agents/closed-chats";
import {
  SupervisorClosedReferences,
  SupervisorReferences,
  supervisorReferences,
} from "./reference-context";
import { supervisorPane } from "./pane";
import { useAskSupervisor } from "./use-ask-supervisor";

/**
 * The ordinary unified chat, including its provider picker and native mobile composer. `embedded`
 * is the same chat as the panel beside Overview's list, which is itself Overview, so it has none.
 */
export function SupervisorPage({
  workspace,
  connected,
  onOpenAgent,
  onOpenProject,
  overviewOpen,
  onCloseOverview,
  onOpenBoard,
  embedded = false,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  onOpenAgent: (id: string) => void;
  overviewOpen: boolean;
  onCloseOverview: () => void;
  embedded?: boolean;
  /** Opens Overview as a page of its own. */
  onOpenBoard?: () => void;
  /** Brings up a workspace, where a file the Supervisor links to opens. */
  onOpenProject: (projectId: string) => void;
}) {
  const agents = useAgents();
  // Supervisor's rows name a chat's workspace by the sidebar's image for it.
  const workspaceImages = useWorkspaceImages(workspace);
  const projectList = workspace?.projects,
    closedList = workspace?.closedProjects;
  // Kept stable between renders, so the composer's mention menu does not re-render with them.
  const references = useMemo(
    () => supervisorReferences({ projects: projectList ?? [], closedProjects: closedList }, agents),
    [projectList, closedList, agents],
  );
  const closedReferences = useMemo(
    () => closedChatIds({ projects: projectList ?? [] }, agents),
    [projectList, agents],
  );
  const connection = useContext(TerminalConnectionContext);
  const compact = useContext(CompactLayoutContext);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const supported =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes(SUPERVISOR_CAPABILITY);
  useEffect(() => {
    if (!connection || !connected || !supported) return;
    let current = true;
    void connection
      .requestSupervisor({ kind: "open" }, crypto.randomUUID())
      .then((result) => {
        if (!current) return;
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not open Supervisor");
      });
    return () => {
      current = false;
    };
  }, [connection, connected, supported, retry]);
  const project = workspace?.supervisor,
    tab = project?.tabs[0],
    pane = supervisorPane(workspace);
  const supervisorId = pane?.sessionId ?? null;
  const { ask, canAsk, focusComposer } = useAskSupervisor(workspace, connected);
  const overview = (
    <SupervisorOverview
      workspace={workspace}
      supervisorId={supervisorId}
      canAsk={canAsk}
      onAsk={ask}
      focusComposer={focusComposer}
      compact={compact}
      open={overviewOpen}
      onClose={onCloseOverview}
      onOpenAgent={onOpenAgent}
      onOpenBoard={onOpenBoard}
    />
  );
  return (
    <AgentStartedContext value={undefined}>
      <SessionLinkContext value={onOpenAgent}>
        <WorkspaceImageContext value={workspaceImages}>
          <div
            className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            data-testid={embedded ? "supervisor-panel" : "supervisor-page"}
          >
            {error ? (
              <div role="alert" className="p-6 text-sm text-destructive">
                {error}
                <Button variant="outline" className="ml-3" onClick={() => setRetry((n) => n + 1)}>
                  Retry
                </Button>
              </div>
            ) : !supported && connected ? (
              <p className="p-6 text-sm text-muted-foreground">
                Update the daemon on this machine to use Supervisor.
              </p>
            ) : project && tab && pane ? (
              // A chat's keys (Escape stops its turn, the dictation shortcut) act only where focus
              // is inside its pane, which the workspace marks with this attribute; so does this page.
              <div className="flex min-h-0 min-w-0 flex-1">
                <div data-pane-id={pane.id} className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <SupervisorReferences value={references}>
                    <SupervisorClosedReferences value={closedReferences}>
                      <WorkspaceFileLinks
                        projects={workspace?.projects ?? []}
                        onShowProject={onOpenProject}
                      >
                        <ChatPane
                          key={project.id}
                          project={project}
                          tab={tab}
                          node={pane}
                          canEdit={connected}
                          // Keep the normal desktop new-chat layout and the phone's bottom composer.
                          start={compact ? undefined : <></>}
                        />
                      </WorkspaceFileLinks>
                    </SupervisorClosedReferences>
                  </SupervisorReferences>
                </div>
                {embedded ? null : compact ? (
                  overviewOpen && overview
                ) : (
                  <OverviewDock
                    open={overviewOpen}
                    onClose={onCloseOverview}
                    start={onOpenBoard && <OpenBoardButton onClick={onOpenBoard} />}
                  >
                    {overview}
                  </OverviewDock>
                )}
              </div>
            ) : (
              <p role="status" className="p-6 text-sm text-muted-foreground">
                {connected ? "Opening Supervisor…" : "Connect to this machine to use Supervisor."}
              </p>
            )}
          </div>
        </WorkspaceImageContext>
      </SessionLinkContext>
    </AgentStartedContext>
  );
}
