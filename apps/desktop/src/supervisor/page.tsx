import { useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { SUPERVISOR_CAPABILITY, type AgentInfo, type WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { ChatPane } from "@/agents/chat";
import { AgentStartedContext } from "@/agents/context";
import { Button } from "@/components/ui/button";
import { WorkspaceFileLinks } from "@/files/provider";
import { WorkspaceImageContext, useWorkspaceImages } from "@/workspace/use-project-icons";
import { SessionLinkContext } from "./session-link";
import { AgentDraftScopeContext, useAgentDraft } from "@/agents/draft";
import { askDraft } from "./ask-question";
import { MAX_SUPERVISOR_REFERENCES, referenceLabel } from "./reference-text";
import { useAgents } from "@/agents/context";
import { SupervisorOverview } from "./overview";
import { closedChatIds } from "@/agents/closed-chats";
import {
  SupervisorClosedReferences,
  SupervisorReferences,
  supervisorAgentName,
  supervisorReferences,
} from "./reference-context";
import { supervisorPane, supervisorProject } from "./pane";
import { reviewKey } from "./overview-model";
import { SupervisorBoard } from "./board";
import { useKanbanGlide } from "./kanban-glide";
import { cn } from "cn";
import { ChatStartContext } from "@/agents/start-note";
import { ChatTopInsetContext } from "@/agents/top-inset";
import { AgentMarkdown } from "@/agents/markdown";
import { botWelcome } from "./bot-roles";
import { QuickActions } from "./quick-actions";
import { BotHeader, BotTitle, NeedsYouDialog } from "./bot-header";
import { toggleReview, useNeedsYouRows, type ReviewState } from "./needs-you-rows";
import { useBoard } from "./use-overview";

/** The ordinary unified chat, including its provider picker and native mobile composer. */
export function SupervisorPage({
  workspace,
  connected,
  onOpenAgent,
  onOpenProject,
  overviewOpen = false,
  onCloseOverview = () => undefined,
  boardOpen: boardShown = false,
  onCloseBoard = () => undefined,
  titleSlot = null,
}: {
  /** The page header's title place, where the avatar and name go over the board; null on a phone. */
  titleSlot?: HTMLElement | null;
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  onOpenAgent: (id: string) => void;
  /** Overview's drawer, on a phone. */
  overviewOpen?: boolean;
  /** The board is showing in place of the chat (desktop only). */
  boardOpen?: boolean;
  onCloseBoard?: () => void;
  onCloseOverview?: () => void;
  /** Brings up a workspace, where a file the Supervisor links to opens. */
  onOpenProject: (projectId: string) => void;
}) {
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  const agents = useAgents();
  // Supervisor's rows name a chat's workspace by the sidebar's image for it.
  const workspaceImages = useWorkspaceImages(workspace);
  const projectList = workspace?.projects,
    closedList = workspace?.closedProjects;
  // Kept stable between renders, so the composer's mention menu does not re-render with them.
  // Chats and workspaces only: there are no bots to name.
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
  const project = supervisorProject(workspace),
    tab = project?.tabs[0],
    pane = supervisorPane(workspace);
  const supervisorId = pane?.sessionId ?? null;
  const agent = agents.find((value) => value.id === supervisorId);
  const draft = useAgentDraft(
    useContext(AgentDraftScopeContext) ?? connection,
    supervisorId ?? "",
    workspace?.machineId,
  );
  const canAsk = !!agent?.threadId && connected && !draft.busy && !draft.uncertain;
  // Asking about a Needs you item mentions its chat in the Supervisor's message, as an `@` mention
  // does, under whatever is drafted already, with the words quoted from it, if any, under that.
  // Nothing is sent: the person says the rest.
  const ask = (worker: AgentInfo, quote?: string) => {
    const label = referenceLabel(supervisorAgentName(worker));
    const reference = {
      id: worker.id,
      kind: "Agent" as const,
      label,
      workspace: names.get(worker.projectId) ?? "",
    };
    draft.setReferences((refs) => [
      ...refs
        .filter((ref) => ref.kind !== reference.kind || ref.id !== reference.id)
        .slice(0, MAX_SUPERVISOR_REFERENCES - 1),
      reference,
    ]);
    draft.setDraft((text) => askDraft(text, label, quote));
  };
  // The phone app's native field has no textarea here; it is focused natively.
  const focusComposer = () =>
    document
      .querySelector<HTMLTextAreaElement>(
        `[data-pane-id="${pane?.id}"] textarea[data-agent-composer]`,
      )
      ?.focus();
  // An empty chat opens with the Supervisor's welcome, in its own message style: fixed text, never
  // sent.
  // Under it, its quick actions fill the composer without sending.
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
          if (text !== null) draft.setDraft(text);
          requestAnimationFrame(focusComposer);
        }}
      />
    </>
  );
  // The Needs you review opens as a dialog, from the header's Needs you line or a board card.
  const askLabel = "Ask Supervisor";
  const waiting = useNeedsYouRows(workspace);
  // The board shows in place of the chat, on a desktop.
  const boardPage = !compact;
  const boardOpen = boardPage && boardShown;
  const board = useBoard(boardPage ? workspace : null);
  // Chat and Kanban switch with the avatar gliding between the centre and the header.
  const { leaving, avatar: glideAvatar } = useKanbanGlide(boardOpen, boardPage);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const working = agent?.status === "working" || agent?.status === "starting";
  // The review works through them oldest first, so it opens on "1 of N" and Next goes newer.
  const reviewRows = [...waiting].reverse();
  const reviewFrom = (key: string) => setReview(toggleReview(review, reviewRows, key));
  const oldest = reviewRows[0];
  // The header's Needs you line opens the review on the oldest item.
  const needsYou =
    compact || !oldest
      ? undefined
      : () => setReview(toggleReview(null, reviewRows, reviewKey(oldest)));
  const overview = (
    <SupervisorOverview
      workspace={workspace}
      reviewing={review?.key ?? null}
      onReview={reviewFrom}
      askLabel={askLabel}
      supervisorId={supervisorId}
      canAsk={canAsk}
      onAsk={ask}
      focusComposer={focusComposer}
      compact={compact}
      open={overviewOpen}
      onClose={onCloseOverview}
      onOpenAgent={onOpenAgent}
    />
  );
  return (
    <AgentStartedContext value={undefined}>
      <SessionLinkContext value={onOpenAgent}>
        <WorkspaceImageContext value={workspaceImages}>
          <div
            className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            data-testid="supervisor-page"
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
              <div className="relative flex min-h-0 min-w-0 flex-1">
                {glideAvatar}
                {boardOpen &&
                  titleSlot &&
                  // Whose board this is: the Supervisor's avatar and name at the header's left,
                  // as a bot's page has its own there.
                  createPortal(
                    <BotTitle
                      workspace={workspace}
                      botId={null}
                      animate
                      count={0}
                      open={false}
                      onNeedsYou={undefined}
                    />,
                    titleSlot,
                  )}
                {(boardOpen || leaving === "kanban") && (
                  <SupervisorBoard
                    leaving={leaving === "kanban"}
                    workspace={workspace}
                    board={board}
                    onReview={reviewFrom}
                    canAsk={canAsk}
                    onAsk={(worker) => {
                      ask(worker);
                      onCloseBoard();
                      requestAnimationFrame(focusComposer);
                    }}
                    onOpenAgent={onOpenAgent}
                    onAskSupervisor={() => {
                      onCloseBoard();
                      requestAnimationFrame(focusComposer);
                    }}
                  />
                )}
                {/* Hidden, not removed, behind the board, so what is drafted there stays. */}
                <div
                  data-pane-id={pane.id}
                  data-supervisor-chat=""
                  // While it fades out over the Kanban, it stays on screen, out of reach.
                  data-glide-leaving={leaving === "chat" ? "" : undefined}
                  aria-hidden={leaving === "chat" || undefined}
                  className={cn(
                    "relative flex min-h-0 min-w-0 flex-1 flex-col",
                    leaving === "chat"
                      ? "pointer-events-none absolute inset-0"
                      : boardOpen && "hidden",
                  )}
                >
                  <BotHeader
                    workspace={workspace}
                    count={waiting.length}
                    working={working}
                    open={!!review}
                    onHeight={setHeaderHeight}
                    onNeedsYou={needsYou}
                  />
                  {!compact && (
                    <NeedsYouDialog
                      workspace={workspace}
                      rows={reviewRows}
                      review={review}
                      setReview={setReview}
                      names={names}
                      askLabel={askLabel}
                      canAsk={canAsk}
                      onAsk={(worker, quote) => {
                        ask(worker, quote);
                        // Asking is done in the chat, so the board gives way to it.
                        if (boardOpen) onCloseBoard();
                        requestAnimationFrame(focusComposer);
                      }}
                      onOpenAgent={onOpenAgent}
                    />
                  )}
                  <SupervisorReferences value={references}>
                    <SupervisorClosedReferences value={closedReferences}>
                      <WorkspaceFileLinks
                        projects={workspace?.projects ?? []}
                        onShowProject={onOpenProject}
                      >
                        <ChatTopInsetContext value={headerHeight}>
                          <ChatStartContext value={welcome}>
                            <ChatPane
                              key={project.id}
                              project={project}
                              tab={tab}
                              node={pane}
                              canEdit={connected}
                              // Keep the normal desktop new-chat layout and the phone's bottom composer.
                              start={compact ? undefined : <></>}
                            />
                          </ChatStartContext>
                        </ChatTopInsetContext>
                      </WorkspaceFileLinks>
                    </SupervisorClosedReferences>
                  </SupervisorReferences>
                </div>
                {/* A desktop has the board instead. */}
                {compact && overviewOpen && overview}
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
