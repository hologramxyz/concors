import { useCallback, useContext, useMemo, useState } from "react";
import type { AgentItem, WorkspaceSnapshot } from "@concors/protocol";
import { AgentLoadingIcon } from "@/agents/activity";
import { ChatPane } from "@/agents/chat";
import { AgentStartedContext, useAgents } from "@/agents/context";
import { AgentMarkdown } from "@/agents/markdown";
import { ChatStartContext } from "@/agents/start-note";
import { ChatTopInsetContext } from "@/agents/top-inset";
import { ChatFrameContext } from "@/agents/chat-frame";
import { SupervisorBubblesContext } from "@/agents/bubbles";
import { closedChatIds } from "@/agents/closed-chats";
import { Button } from "@/components/ui/button";
import { CompactLayoutContext } from "@/components/compact-layout";
import { WorkspaceFileLinks } from "@/files/provider";
import { WorkspaceImageContext, useWorkspaceImages } from "@/workspace/use-project-icons";
import { botWelcome } from "./bot-roles";
import { supervisorPane, supervisorProject } from "./pane";
import { QuickActions } from "./quick-actions";
import { useReplySuggestion } from "./use-reply-suggestion";
import {
  ChatItemsListener,
  ComposerSuggestionContext,
  OneSendButtonContext,
} from "@/agents/composer-extras";
import {
  SupervisorClosedReferences,
  SupervisorReferences,
  supervisorReferences,
} from "./reference-context";
import { SessionLinkContext } from "./session-link";
import type { SupervisorSession } from "./use-supervisor";

/**
 * The Supervisor's chat and composer, as any chat's, with what only it has: its rows link to the
 * chats it names, `@` mentions chats and workspaces, files it names open in their workspace, and an
 * empty chat opens with its welcome and quick starts.
 */
export function SupervisorChat({
  workspace,
  connected,
  session,
  onOpenAgent,
  onOpenProject,
  topInset = 0,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  session: SupervisorSession;
  onOpenAgent: (id: string) => void;
  /** Brings up a workspace, where a file the Supervisor links to opens. */
  onOpenProject: (projectId: string) => void;
  /** Room the timeline leaves at its top for a header floating over it. */
  topInset?: number;
}) {
  const agents = useAgents();
  const compact = useContext(CompactLayoutContext);
  // Its one reply-box suggestion, from what its chat has loaded: in its popup and the phone's sheet.
  const [items, setItems] = useState<readonly AgentItem[]>([]);
  const hearItems = useCallback((next: readonly AgentItem[]) => setItems(next), []);
  // Only chats Overview lists count: those in open workspaces.
  const openProjects = useMemo(
    () => new Set((workspace?.projects ?? []).map((project) => project.id)),
    [workspace?.projects],
  );
  const offered = useReplySuggestion(items, openProjects);
  const { popup } = useContext(ChatFrameContext);
  const suggestion = popup || compact ? offered : null;
  const workspaceImages = useWorkspaceImages(workspace);
  const projectList = workspace?.projects,
    closedList = workspace?.closedProjects;
  // Kept stable between renders, so the composer's mention menu does not re-render with them.
  const supervisorProjectId = workspace?.supervisor?.id,
    botList = workspace?.bots;
  const references = useMemo(
    () =>
      supervisorReferences(
        {
          projects: projectList ?? [],
          closedProjects: closedList,
          supervisor: supervisorProjectId ? { id: supervisorProjectId } : undefined,
          bots: botList,
        },
        agents,
      ),
    [projectList, closedList, agents, botList, supervisorProjectId],
  );
  const closedReferences = useMemo(
    () => closedChatIds({ projects: projectList ?? [] }, agents),
    [projectList, agents],
  );
  const project = supervisorProject(workspace),
    tab = project?.tabs[0],
    pane = supervisorPane(workspace);
  // An empty chat opens with the Supervisor's welcome, in its own message style: fixed text, never
  // sent. Under it, its quick actions fill the composer without sending.
  const welcome = (
    <>
      <article data-bot-welcome="" className="py-1 text-left text-foreground">
        <div className="chat-markdown break-words">
          <AgentMarkdown>{botWelcome(null, undefined)}</AgentMarkdown>
        </div>
      </article>
      <QuickActions
        supervisor
        role={undefined}
        onPick={(text) => {
          if (text !== null) session.setDraft(text);
          requestAnimationFrame(session.focusComposer);
        }}
      />
    </>
  );
  if (session.error)
    return (
      <div role="alert" className="p-6 text-sm text-destructive">
        {session.error}
        <Button variant="outline" className="ml-3" onClick={session.retry}>
          Retry
        </Button>
      </div>
    );
  if (!session.supported && connected)
    return (
      <p className="p-6 text-sm text-muted-foreground">
        Update the daemon on this machine to use Supervisor.
      </p>
    );
  if (!project || !tab || !pane)
    return (
      // Where its chat will be, in the middle, with the app's spinner while it opens.
      <p
        role="status"
        className="flex flex-1 items-center justify-center gap-2 p-6 text-sm text-muted-foreground"
      >
        {connected && <AgentLoadingIcon className="size-3.5" />}
        {connected ? "Opening Supervisor…" : "Connect to this machine to use Supervisor."}
      </p>
    );
  return (
    <AgentStartedContext value={undefined}>
      <SessionLinkContext value={onOpenAgent}>
        <WorkspaceImageContext value={workspaceImages}>
          {/* A chat's keys (Escape stops its turn, the dictation shortcut) act only where focus is
              inside its pane, which the workspace marks with this attribute; so does this chat. */}
          <div
            data-pane-id={pane.id}
            data-supervisor-chat=""
            data-testid="supervisor-page"
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
          >
            <SupervisorReferences value={references}>
              <SupervisorClosedReferences value={closedReferences}>
                <WorkspaceFileLinks
                  projects={workspace?.projects ?? []}
                  onShowProject={onOpenProject}
                >
                  <ChatTopInsetContext value={topInset}>
                    <ChatStartContext value={welcome}>
                      <ChatItemsListener value={hearItems}>
                        <ComposerSuggestionContext value={suggestion}>
                          <OneSendButtonContext value={popup}>
                            <SupervisorBubblesContext value>
                              <ChatPane
                                key={project.id}
                                project={project}
                                tab={tab}
                                node={pane}
                                canEdit={connected}
                                // The desktop's new-chat layout, and the phone's bottom composer.
                                start={compact ? undefined : <></>}
                              />
                            </SupervisorBubblesContext>
                          </OneSendButtonContext>
                        </ComposerSuggestionContext>
                      </ChatItemsListener>
                    </ChatStartContext>
                  </ChatTopInsetContext>
                </WorkspaceFileLinks>
              </SupervisorClosedReferences>
            </SupervisorReferences>
          </div>
        </WorkspaceImageContext>
      </SessionLinkContext>
    </AgentStartedContext>
  );
}
