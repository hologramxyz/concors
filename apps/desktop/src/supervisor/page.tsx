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
import { OverviewDock } from "./overview-dock";
import { closedChatIds } from "@/agents/closed-chats";
import {
  SupervisorClosedReferences,
  SupervisorReferences,
  supervisorAgentName,
  supervisorReferences,
  botReferences,
} from "./reference-context";
import { botOf, supervisorPane, supervisorProject } from "./pane";
import { BotRowsContext, BotWorkContext, type RowBot } from "./bot-rows";
import { reviewKey } from "./overview-model";
import { SupervisorBoard } from "./board";
import { useKanbanGlide } from "./kanban-glide";
import { cn } from "cn";
import { ChatStartContext } from "@/agents/start-note";
import { ChatTopInsetContext } from "@/agents/top-inset";
import { AgentMarkdown } from "@/agents/markdown";
import { botWelcome } from "./bot-roles";
import { QuickActions } from "./quick-actions";
import { BotSettingsDialog, SupervisorSettingsDialog } from "./bot-dialog";
import { canSaveSupervisorLook } from "./bot-look";
import { BotShapeContext } from "./bot-shape-context";
import { botShape } from "./bot-shapes";
import { BotHeader, BotTitle, NeedsYouDialog } from "./bot-header";
import { SupervisorTurnContext, type SupervisorTurn } from "./bot-turn-state";
import { toggleReview, useNeedsYouRows, type ReviewState } from "./needs-you-rows";
import { botBoard, failedRows, useBoard, useBotOwners } from "./use-overview";

/** The ordinary unified chat, including its provider picker and native mobile composer. */
export function SupervisorPage({
  workspace,
  connected,
  onOpenAgent,
  onOpenProject,
  overviewOpen,
  onCloseOverview,
  boardOpen: boardShown = false,
  onCloseBoard = () => undefined,
  onOpenBot,
  botId = null,
  titleSlot = null,
}: {
  /** The page header's title place, where a bot's avatar and name go; null on a phone. */
  titleSlot?: HTMLElement | null;
  workspace: WorkspaceSnapshot | null;
  /** The bot to show; null for the original Supervisor. */
  botId?: string | null;
  connected: boolean;
  onOpenAgent: (id: string) => void;
  overviewOpen: boolean;
  /** The original Supervisor's board is showing in place of its chat (desktop only). */
  boardOpen?: boolean;
  onCloseBoard?: () => void;
  /** Opens a bot's page from the board; null is the original Supervisor's. */
  onOpenBot?: ((botId: string | null) => void) | undefined;
  onCloseOverview: () => void;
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
  // Every other bot can be named too, so the person can bring one in.
  const supervisorProjectId = workspace?.supervisor?.id,
    botList = workspace?.bots;
  const references = useMemo(
    () => [
      ...supervisorReferences(
        {
          projects: projectList ?? [],
          closedProjects: closedList,
          supervisor: supervisorProjectId ? { id: supervisorProjectId } : undefined,
          bots: botList,
        },
        agents,
      ),
      ...botReferences(supervisorProjectId, botList ?? [], botId ?? supervisorProjectId),
    ],
    [projectList, closedList, agents, botList, supervisorProjectId, botId],
  );
  const shapes = useMemo(
    () =>
      new Map(
        [supervisorProjectId, ...(botList ?? []).map((bot) => bot.id)].flatMap((id) =>
          id
            ? [[id, botShape({ bots: botList }, id === supervisorProjectId ? null : id)] as const]
            : [],
        ),
      ),
    [botList, supervisorProjectId],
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
      .requestSupervisor({ kind: "open", ...(botId ? { botId } : {}) }, crypto.randomUUID())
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
  }, [connection, connected, supported, retry, botId]);
  const project = supervisorProject(workspace, botId),
    tab = project?.tabs[0],
    pane = supervisorPane(workspace, botId);
  const bot = botId ? workspace?.bots?.find((item) => item.id === botId) : undefined;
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
  // An empty chat opens with the bot's welcome, in its own message style: fixed text, never sent.
  // Under it, its quick actions fill the composer without sending.
  const welcome = (
    <>
      <article data-bot-welcome="" className="py-1 text-left text-foreground">
        <div className="chat-markdown break-words">
          <AgentMarkdown>{botWelcome(bot ? bot.name : null, bot?.role)}</AgentMarkdown>
        </div>
      </article>
      <QuickActions
        supervisor={!bot}
        role={bot?.role}
        onPick={(text) => {
          if (text !== null) draft.setDraft(text);
          requestAnimationFrame(focusComposer);
        }}
      />
    </>
  );
  // The Needs you review opens as a dialog, from the header's Needs you line or an Overview row.
  const botName = bot?.name;
  const askLabel = `Ask ${botName ?? "Supervisor"}`;
  // The original Supervisor's are the whole team's, its Kanban's Needs you column, on either view.
  const waiting = useNeedsYouRows(workspace, botId);
  // The original Supervisor's page shows every bot's work on a board in place of its chat, from
  // the button that opens Overview on a bot's page. Only read there.
  // A bot's page has its own Kanban: the same board, only its chats and its hand-offs.
  const boardPage = !compact;
  const boardOpen = boardPage && boardShown;
  const allWork = useBoard(boardPage ? workspace : null);
  const board = botId ? botBoard(allWork, botId) : allWork;
  // The original's Chat and Kanban switch with its avatar gliding between the centre and the
  // header; a bot's avatar stays in its header.
  const { leaving, avatar: glideAvatar } = useKanbanGlide(boardOpen && !botId, boardPage && !botId);
  // Kept per bot, so switching bots never shows another bot's card.
  const [reviewed, setReviewed] = useState<{ botId: string | null; review: ReviewState | null }>({
    botId,
    review: null,
  });
  const review = reviewed.botId === botId ? reviewed.review : null;
  const setReview = (next: ReviewState | null) => setReviewed({ botId, review: next });
  const [headerHeight, setHeaderHeight] = useState(0);
  // A bot's name and role are changed from its avatar; the original Supervisor's are fixed.
  const [settings, setSettings] = useState(false);
  // The original Supervisor's look can be changed where its daemon keeps it.
  const lookEditable = canSaveSupervisorLook(connection);
  const working = agent?.status === "working" || agent?.status === "starting";
  // What the original Supervisor's own chat says its turn is doing, for its floating character.
  const [turn, setTurn] = useState<SupervisorTurn | null>(null);
  // The review works through them oldest first, so it opens on "1 of N" and Next goes newer.
  const reviewRows = [...waiting].reverse();
  const reviewFrom = (key: string) => setReview(toggleReview(review, reviewRows, key));
  const oldest = reviewRows[0];
  // The header's Needs you line opens the review on the oldest item.
  const needsYou =
    compact || !oldest
      ? undefined
      : () => setReview(toggleReview(null, reviewRows, reviewKey(oldest)));
  // Asking a bot about its item: its page, once it shows, with its composer ready for the question.
  const askBot = (id: string | null) => {
    if (id) onOpenBot?.(id);
    let tries = 20;
    const focus = () => {
      const field = document.querySelector<HTMLTextAreaElement>(
        '[data-testid="supervisor-page"] [data-pane-id]:not(.hidden) textarea[data-agent-composer]',
      );
      if (field && field.offsetParent) field.focus();
      else if (--tries > 0) setTimeout(focus, 50);
    };
    requestAnimationFrame(focus);
  };
  // In the original Supervisor's chat, a bot's work shows with the bot in place of the workspace,
  // its Needs you actions opening this page's review or asking that bot.
  const botOwners = useBotOwners(botId ? null : workspace);
  // Kept while the bots, the chats and who owns them stay the same, so the chat's rows refold only
  // when one of them changes.
  const rowBot = useMemo(
    () =>
      (sessionId: string): RowBot | null => {
        const worker = agents.find((value) => value.id === sessionId);
        const own = !!worker?.supervisor;
        const owner = botOf(
          workspace,
          own ? (worker?.projectId ?? "") : (botOwners.get(sessionId) ?? ""),
        );
        return owner
          ? { botId: owner.id, name: owner.name, shape: botShape(workspace, owner.id), own }
          : null;
      },
    [agents, workspace, botOwners],
  );
  const botRows = botId
    ? null
    : {
        botOf: rowBot,
        review: compact
          ? undefined
          : (sessionId: string) => {
              const row = reviewRows.find((value) => value.agent.id === sessionId);
              // Nothing waits on the person any more: its chat says what happened.
              if (row) setReview(toggleReview(null, reviewRows, reviewKey(row)));
              else onOpenAgent(sessionId);
            },
        ask: (id: string) => askBot(id),
        canAsk: connected,
        askHere: {
          label: askLabel,
          onAsk: (worker: AgentInfo) => {
            ask(worker);
            requestAnimationFrame(focusComposer);
          },
          canAsk,
        },
      };
  // On a bot's page, its work rows open this page's review and ask this bot.
  const botWork = botId
    ? {
        review: compact
          ? undefined
          : (sessionId: string) => {
              const row = reviewRows.find((value) => value.agent.id === sessionId);
              if (row) setReview(toggleReview(null, reviewRows, reviewKey(row)));
              else onOpenAgent(sessionId);
            },
        askHere: {
          label: askLabel,
          onAsk: (worker: AgentInfo) => {
            ask(worker);
            requestAnimationFrame(focusComposer);
          },
          canAsk,
        },
      }
    : null;
  const overview = (
    <SupervisorOverview
      workspace={workspace}
      botId={botId}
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
          <BotShapeContext value={shapes}>
            <BotRowsContext value={botRows}>
              <BotWorkContext value={botWork}>
                <div
                  className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                  data-testid="supervisor-page"
                >
                  {error ? (
                    <div role="alert" className="p-6 text-sm text-destructive">
                      {error}
                      <Button
                        variant="outline"
                        className="ml-3"
                        onClick={() => setRetry((n) => n + 1)}
                      >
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
                        !bot &&
                        titleSlot &&
                        // Whose board this is: the Supervisor's avatar and name at the header's left,
                        // as a bot's page has its own there.
                        createPortal(
                          <BotTitle
                            workspace={workspace}
                            botId={null}
                            count={0}
                            open={false}
                            onNeedsYou={undefined}
                            onSettings={lookEditable ? () => setSettings(true) : undefined}
                          />,
                          titleSlot,
                        )}
                      {(boardOpen || leaving === "kanban") && (
                        <SupervisorBoard
                          botId={botId}
                          askLabel={askLabel}
                          leaving={leaving === "kanban"}
                          workspace={workspace}
                          board={board}
                          onOpenBot={(id) => {
                            onCloseBoard();
                            onOpenBot?.(id);
                          }}
                          onReview={reviewFrom}
                          canAsk={canAsk}
                          onAsk={(worker) => {
                            ask(worker);
                            onCloseBoard();
                            requestAnimationFrame(focusComposer);
                          }}
                          onAskBot={(id) => {
                            onCloseBoard();
                            askBot(id);
                          }}
                          onOpenChat={onOpenAgent}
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
                        {bot && titleSlot && !compact ? (
                          // A bot's avatar and name sit at the left of the page's header.
                          createPortal(
                            <BotTitle
                              workspace={workspace}
                              botId={bot.id}
                              count={waiting.length}
                              failed={failedRows(waiting)}
                              onSettings={() => setSettings(true)}
                              open={!!review}
                              onNeedsYou={needsYou}
                            />,
                            titleSlot,
                          )
                        ) : (
                          <BotHeader
                            workspace={workspace}
                            botId={botId}
                            count={waiting.length}
                            working={working}
                            state={turn?.state}
                            onSettle={turn?.land}
                            onSettings={bot || lookEditable ? () => setSettings(true) : undefined}
                            open={!!review}
                            onHeight={setHeaderHeight}
                            onNeedsYou={needsYou}
                          />
                        )}
                        {settings && bot && (
                          <BotSettingsDialog
                            bot={bot}
                            workspace={workspace}
                            onClose={() => setSettings(false)}
                          />
                        )}
                        {settings && !bot && (
                          <SupervisorSettingsDialog
                            workspace={workspace}
                            onClose={() => setSettings(false)}
                          />
                        )}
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
                              <ChatTopInsetContext
                                value={bot && titleSlot && !compact ? 0 : headerHeight}
                              >
                                <ChatStartContext value={welcome}>
                                  <SupervisorTurnContext value={botId ? null : setTurn}>
                                    <ChatPane
                                      key={project.id}
                                      project={project}
                                      tab={tab}
                                      node={pane}
                                      canEdit={connected}
                                      // Keep the normal desktop new-chat layout and the phone's bottom composer.
                                      start={compact ? undefined : <></>}
                                    />
                                  </SupervisorTurnContext>
                                </ChatStartContext>
                              </ChatTopInsetContext>
                            </WorkspaceFileLinks>
                          </SupervisorClosedReferences>
                        </SupervisorReferences>
                      </div>
                      {compact
                        ? overviewOpen && overview
                        : // The original Supervisor has the board instead; a bot's stays beside both.
                          !!botId && (
                            <OverviewDock open={overviewOpen} onClose={onCloseOverview}>
                              {overview}
                            </OverviewDock>
                          )}
                    </div>
                  ) : (
                    <p role="status" className="p-6 text-sm text-muted-foreground">
                      {connected
                        ? "Opening Supervisor…"
                        : "Connect to this machine to use Supervisor."}
                    </p>
                  )}
                </div>
              </BotWorkContext>
            </BotRowsContext>
          </BotShapeContext>
        </WorkspaceImageContext>
      </SessionLinkContext>
    </AgentStartedContext>
  );
}
