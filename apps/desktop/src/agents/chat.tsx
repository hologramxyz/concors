import { sessionProjects } from "@concors/protocol";
import { ChatError } from "./chat-error";
import { PendingInput } from "./pending-input";
import { approvalItemId } from "./approval-details";
import { AgentAccountPrompt } from "./account-prompt";
import { AgentLimitPrompt } from "./limit-prompt";
import { completedTurnFooters } from "./duration";
import { canFork, forkReplies, useForkChat } from "./fork";
import { AgentComposer } from "./composer";
import { LiveLine, TimelineItem } from "./timeline-item";
import { genericLive, useLiveVoice } from "./live-voice";
import { HIDE_NATIVE_SCROLLBAR, OverlayScrollbar } from "./overlay-scrollbar";
import { liveLineRow, liveStep, stepGroups } from "./step-groups";
import { answeredRuns } from "@/supervisor/answered-notice";
import { botFolds, finishedFolds, finishedRuns } from "@/supervisor/finished-notice";
import { BotRowsContext, BotWorkContext, LatestNoticeContext } from "@/supervisor/bot-rows";
import { latestNotices, noticeSessionId } from "@/supervisor/notice-session";
import { workRows } from "@/supervisor/session-work";
import { SessionWorkRows } from "@/supervisor/session-work-row";
import { useSupervisorDeliveries } from "@/supervisor/use-overview";
import { rememberAnswer } from "@/supervisor/session-state";
import { pausedRuns } from "@/supervisor/paused-notice";
import { SupervisorReferences, type SupervisorReference } from "@/supervisor/reference-context";
import { useViewedAgent } from "@/notifications/context";
import { CompactLayoutContext, PaneVisibilityContext } from "@/components/compact-layout";
import { ChatStartContext } from "./start-note";
import { ChatTopInsetContext } from "./top-inset";
import { OwnFolderContext } from "./short-path";
import { botName } from "@/supervisor/pane";
import { botLook } from "@/supervisor/bot-look";
import {
  BOT_CHAT_GAP,
  BotReplyGroup,
  GroupCharacter,
  LiveSlot,
} from "@/supervisor/bot-turn-character";
import { isWorkedFor, replyGroups } from "@/supervisor/reply-groups";
import {
  SupervisorTurnContext,
  canDrawCharacter,
  liveCharacterState,
  supervisorTurnState,
  useTurnPhase,
} from "@/supervisor/bot-turn-state";
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowDown, ArrowUp, Bot, Brain, MessageSquare, Mic, Plus } from "lucide-react";
import {
  findAgentModel,
  type AgentInfo,
  type AgentItem,
  type AgentOperation,
  type LayoutNode,
  type ProviderStatus,
  type WorkspaceProject,
  type WorkspaceTab,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { PlanProgress } from "./plan-progress";
import { useAgents } from "./context";
import { useConversation } from "./conversation";
import { ProviderSwitchNotice } from "./provider-switch-notice";
import { useConversationScroll } from "./conversation-scroll";
import { useTabVisible } from "@/workspace/tab-visibility";
import { MessageNavigation } from "./message-navigation";
import { sentPrompts } from "./prompt-history";
import { useMessageIndex } from "./message-index";
import { Button } from "@/components/ui/button";
import { forgetPendingResume, pendingResume } from "./pending-resume";
import { rememberProviders } from "./session-cache";
import { ControlPicker } from "./control-picker";
import { ProviderIcon } from "./provider-icon";
import { defaultProvider, useStartingProvider } from "./default-provider";
import { AgentModelPicker } from "./model-picker";
import { ContextMeter } from "./context-meter";
import { useAgentModelSelection } from "./use-model-selection";
import { hasConversation } from "./provider-switch";
import { timelineView, type TimelineEntry } from "./thinking";
import { PinnedSubAgents } from "./pinned-sub-agents";
import { knownSubAgentRows, runningSubAgents } from "./running-sub-agents";
import { SubAgentViewContext, type SubAgentTarget } from "./sub-agent-context";
import { SubAgentPanel } from "./sub-agent-view";

export function ChatPane({
  project,
  tab,
  node,
  canEdit,
  start,
}: {
  project: WorkspaceProject;
  tab: WorkspaceTab;
  node: Extract<LayoutNode, { kind: "pane" }>;
  canEdit: boolean;
  /** Shown under the prompt box until the chat's first turn, which centres the box in the pane. */
  start?: ReactNode;
}) {
  const connection = useContext(TerminalConnectionContext);
  const compact = useContext(CompactLayoutContext);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const attempted = useRef(false);
  const startId = useRef(crypto.randomUUID());
  const available =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes("agent-chat");
  // A new chat waits for its provider to be chosen; a daemon that cannot list them picks its own.
  const choosesProvider =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes("provider-settings");
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  // A tab opened to resume a CLI's own session starts with that session's provider.
  const [resumeTarget] = useState(() => pendingResume(node.id));
  const resumed = useRef(false);
  const [provider, setProvider] = useState<string | null>(resumeTarget?.provider ?? null);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const startingProvider = useStartingProvider();
  // The pane learns its session a moment before the agent arrives. A chat that began here keeps
  // the start screen until then, so the real one opens already in place.
  const [startedHere, setStartedHere] = useState(!node.sessionId);
  const agents = useAgents();
  const latestAgents = useRef(agents);
  useEffect(() => {
    latestAgents.current = agents;
  });
  useEffect(() => {
    if (node.sessionId || !canEdit || !choosesProvider || !connection) return;
    let current = true;
    void connection
      .requestProvider({ kind: "list" }, crypto.randomUUID())
      .then((result) => {
        if (!current) return;
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        rememberProviders(connection, result.outcome.providers, result.outcome.revision);
        // Subscriptions are accounts of their engine, which every chat on the machine shares.
        const list = result.outcome.providers.filter((p) => p.enabled && !p.subscription);
        setProviders(list);
        // The prompt box is ready at once; its model chip changes the provider before sending.
        setProvider(
          (current) =>
            current ??
            defaultProvider(
              list.filter((p) => p.installed).map((p) => p.id),
              latestAgents.current,
            ),
        );
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not load providers");
      });
    return () => {
      current = false;
    };
  }, [node.sessionId, canEdit, choosesProvider, connection, retry]);
  useEffect(() => {
    if (
      node.sessionId ||
      !canEdit ||
      !available ||
      !connection?.workspace ||
      attempted.current ||
      (choosesProvider && !provider)
    )
      return;
    attempted.current = true;
    const current = connection.workspace;
    const currentProject = sessionProjects(current).find((item) => item.id === project.id);
    if (!currentProject) return;
    void connection
      .requestAgent(
        {
          kind: "start",
          epoch: current.epoch,
          projectId: project.id,
          tabId: tab.id,
          paneId: node.id,
          expectedVersion: currentProject.version,
          ...(provider ? { provider } : {}),
        },
        startId.current,
      )
      .then((result) => {
        if (result.outcome.status === "error") {
          startId.current = crypto.randomUUID();
          // A refused start can be tried with another provider.
          attempted.current = false;
          setProvider(null);
          throw new Error(result.outcome.message);
        }
        setStartedHere(false);
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not prepare agent");
      });
  }, [
    node.sessionId,
    node.id,
    canEdit,
    available,
    choosesProvider,
    provider,
    connection,
    project.id,
    tab.id,
    retry,
  ]);
  // Once its new chat is ready, it takes over the session: the CLI's history becomes the chat's.
  const bound = node.sessionId ? agents.find((agent) => agent.id === node.sessionId) : undefined;
  if (startedHere && bound) setStartedHere(false);
  useEffect(() => {
    const target = resumeTarget;
    if (!target || resumed.current || !connection || !bound) return;
    if (["starting", "working"].includes(bound.status)) return;
    resumed.current = true;
    forgetPendingResume(node.id);
    void connection
      .requestAgent(
        {
          kind: "resume-session",
          sessionId: bound.id,
          provider: target.provider,
          nativeSessionId: target.nativeSessionId,
          expectedRevision: bound.revision,
        },
        crypto.randomUUID(),
      )
      .then((result) => {
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
      })
      .catch((cause: unknown) =>
        setResumeError(cause instanceof Error ? cause.message : "Could not resume the chat"),
      );
  }, [bound, connection, node.id, resumeTarget]);
  if (node.sessionId && !(start && startedHere && !bound)) {
    const chat = (
      <Chat key={node.sessionId} sessionId={node.sessionId} canEdit={canEdit} start={start} />
    );
    return resumeError ? (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <p role="alert" className="shrink-0 px-[24px] pt-3 text-xs text-destructive">
          {resumeError}
        </p>
        {chat}
      </div>
    ) : (
      chat
    );
  }
  // Asked only when no provider could be picked: none is installed, or the picked one failed.
  const asking = choosesProvider && !!providers && !provider;
  return (
    <div
      className={`flex min-h-0 min-w-0 flex-1 flex-col ${compact ? "" : "agent-conversation"}`}
      aria-label="Agent conversation"
    >
      <div className="min-h-0 flex-1" role="log" aria-label="Chat timeline" />
      {start && (
        <StartHeading
          provider={provider ?? startingProvider}
          listing={choosesProvider && !providers && !error}
        />
      )}
      <div
        className={`shrink-0 px-[24px] pt-2 pb-3 ${compact ? "" : "agent-composer-dock sticky bottom-0 bg-background"}`}
      >
        <div className="mx-auto max-w-chat space-y-3">
          {error && (
            <div role="alert" className="flex items-center gap-2 text-xs text-destructive">
              {error}
              <Button
                variant="outline"
                disabled={!canEdit || !available}
                onClick={() => {
                  attempted.current = false;
                  setError(null);
                  setRetry((value) => value + 1);
                }}
              >
                Retry
              </Button>
            </div>
          )}
          <div
            data-new-chat-starting={start ? true : undefined}
            className={`rounded-2xl border bg-background p-2 ${start ? "agent-composer-form shadow-sm" : ""}`}
          >
            <textarea
              data-agent-composer
              aria-label="Preparing agent"
              placeholder={start || compact ? START_PLACEHOLDER : "Reply…"}
              disabled
              className={`agent-composer-input min-h-16 w-full resize-none bg-transparent px-3 py-3 outline-none ${start ? "max-h-[min(40cqh,26rem)]" : ""}`}
            />
            {start && !asking && (
              <StartToolbar
                provider={provider ?? startingProvider}
                directory={node.directory ?? project.directory}
              />
            )}
            {asking && (
              <div className="flex items-center gap-1 px-1">
                <ControlPicker
                  label="Providers"
                  showValue
                  value={provider ?? ""}
                  selectedLabel={
                    provider
                      ? (providers?.find((p) => p.id === provider)?.label ?? provider)
                      : "Select a provider"
                  }
                  icon={<Bot className="size-4" />}
                  disabled={!canEdit || !available}
                  options={(providers ?? []).map((p) => ({
                    id: p.id,
                    label: p.label,
                    description: p.installed ? undefined : "Not installed yet",
                    icon: <ProviderIcon provider={p.id} />,
                  }))}
                  onSelect={setProvider}
                />
              </div>
            )}
          </div>
        </div>
      </div>
      {start && <StartSpace open>{start}</StartSpace>}
    </div>
  );
}

/** The heading says what the start screen is for, so its prompt box asks more briefly. */
const START_PLACEHOLDER = "Ask anything…";

/** Above the start screen's prompt box: the mark of the provider its chip has selected. */
function StartHeading({ provider, listing }: { provider: string | null; listing?: boolean }) {
  const welcome = useContext(ChatStartContext);
  if (welcome)
    return (
      <div className="start-heading flex shrink-0 justify-center px-[24px] pt-2 pb-[calc(48px-0.5rem)]">
        <div className="w-full max-w-chat">{welcome}</div>
      </div>
    );
  return (
    // 48px to the prompt box, less the 0.5rem its footer already pads above it.
    <div className="start-heading flex shrink-0 flex-col items-center gap-3 px-[24px] pt-2 pb-[calc(48px-0.5rem)] text-center text-muted-foreground">
      <span className="start-heading-icon flex">
        {provider ? (
          <ProviderIcon provider={provider} size={40} />
        ) : listing ? (
          <MessageSquare size={40} className="invisible" aria-hidden="true" />
        ) : (
          <MessageSquare className="size-10" aria-hidden="true" />
        )}
      </span>
      <h2 className="text-lg font-medium text-foreground">What should we build?</h2>
    </div>
  );
}

/**
 * The prompt box's row before its chat exists, drawn from the provider's latest chat so the real
 * row replaces it unchanged. Nothing here works yet, so all of it is inert.
 */
function StartToolbar({ provider, directory }: { provider: string | null; directory: string }) {
  const agents = useAgents();
  const latest = agents
    .filter((agent) => agent.provider === provider)
    .reduce<AgentInfo | undefined>(
      (found, agent) => (!found || agent.startedAt > found.startedAt ? agent : found),
      undefined,
    );
  const like: AgentInfo | undefined = latest && {
    ...withoutReports(latest),
    directory,
    model: null,
    context: null,
    threadId: null,
    turnId: null,
    status: "starting",
    turnStartedAt: null,
    nativeImport: false,
  };
  return (
    <div inert className="agent-composer-toolbar flex items-center gap-1 px-1">
      <div className="agent-composer-controls">
        <button type="button" aria-label="Attach files" className="agent-control">
          <Plus className="size-4" />
        </button>
        {like && <StartModelControls agent={like} />}
      </div>
      <div className="mobile-composer-primary ml-auto flex shrink-0 items-center gap-1">
        <div className="agent-composer-utilities">
          {like && <ContextMeter agent={like} />}
          <button
            type="button"
            disabled
            aria-label="Start dictation"
            className="agent-control text-muted-foreground"
          >
            <Mic className="size-4" />
          </button>
        </div>
        <button
          type="button"
          disabled
          aria-label="Send"
          className="rounded-lg bg-primary p-2 text-primary-foreground disabled:opacity-30"
        >
          <ArrowUp className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** What only the provider's own chat reports: a new chat has none of it until it is ready. */
function withoutReports({ models: _models, controls: _controls, ...agent }: AgentInfo) {
  return agent;
}

function StartModelControls({ agent }: { agent: AgentInfo }) {
  const { currentModels, selection } = useAgentModelSelection(agent, ignoreSelection, false);
  const effortModel = findAgentModel(currentModels, selection.value);
  const effort = agent.settings?.effort;
  return (
    <>
      <AgentModelPicker agent={agent} disabled onSelect={ignoreSelection} />
      {!!effortModel?.efforts.length && (
        <ControlPicker
          label="Thinking effort"
          showValue
          value={effort ?? ""}
          selectedLabel={
            effort
              ? effort.charAt(0).toUpperCase() + effort.slice(1)
              : `Default (${effortModel.defaultEffort ?? "automatic"})`
          }
          icon={<Brain className="size-4" />}
          options={[]}
          onSelect={ignoreSelection}
        />
      )}
    </>
  );
}

const ignoreSelection = () => undefined;

/**
 * Below the prompt box on the start screen. It is taller than the timeline above, so the column
 * sits a little above the middle of the pane. It holds the other ways to start, which a short
 * pane hides first, which is also what lets the box down to the bottom of the pane. It shrinks away
 * with the first message, easing the box down.
 */
function StartSpace({ open, children }: { open: boolean; children: ReactNode }) {
  const space = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(true);
  // A notice above the composer can take the room a height query would count on. Worked out from
  // what the rest of the pane uses, since this space's own height is gone once it is hidden.
  useLayoutEffect(() => {
    const own = space.current;
    const conversation = own?.closest(".agent-conversation");
    if (!open || !own || !conversation) return;
    const others = () =>
      [...conversation.children].filter(
        (child) => child !== own && !child.matches(".chat-timeline-shell, [role=log]"),
      );
    const measure = () => {
      const used = others().reduce((sum, child) => sum + child.getBoundingClientRect().height, 0);
      setRoom((conversation.clientHeight - used) * START_SPACE_SHARE >= START_ROW_HEIGHT);
    };
    const resized = new ResizeObserver(measure);
    const watch = () => {
      resized.disconnect();
      resized.observe(conversation);
      others().forEach((child) => resized.observe(child));
      measure();
    };
    const changed = new MutationObserver(watch);
    changed.observe(conversation, { childList: true });
    watch();
    return () => {
      resized.disconnect();
      changed.disconnect();
    };
  }, [open]);
  return (
    <div
      ref={space}
      className={`start-space min-h-0 basis-0 overflow-hidden px-[24px] transition-[flex-grow] duration-300 ease-out motion-reduce:transition-none ${open ? "grow-[1.5]" : "grow-0"} ${room ? "" : "hidden"}`}
    >
      <div className="mx-auto h-full max-w-chat">{children}</div>
    </div>
  );
}

/** Its share of the room left over, against the timeline's 1 to its 1.5. */
const START_SPACE_SHARE = 0.6;
const START_ROW_HEIGHT = 36;

export function Chat({
  sessionId,
  canEdit,
  start,
}: {
  sessionId: string;
  canEdit: boolean;
  start?: ReactNode;
}) {
  const compact = useContext(CompactLayoutContext);
  const paneVisible = useContext(PaneVisibilityContext);
  const visible = useTabVisible() && paneVisible;
  useViewedAgent(sessionId, visible);
  const connection = useContext(TerminalConnectionContext);
  const agent = useAgents().find((a) => a.id === sessionId);
  const conversation = useConversation(sessionId);
  const [busy, setBusy] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subAgent, setSubAgent] = useState<SubAgentTarget | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const { scroll, onScroll, atBottom, latest, jumpToMessage } = useConversationScroll(
    conversation,
    visible,
  );
  const messageIndex = useMessageIndex(
    sessionId,
    agent?.historyRevision ?? 0,
    conversation.ready,
    conversation.items,
  );
  const footers = useMemo(() => completedTurnFooters(conversation.items), [conversation.items]);
  const replies = useMemo(() => forkReplies(conversation.items), [conversation.items]);
  const sent = useMemo(() => sentPrompts(conversation.items), [conversation.items]);
  const latestReply = conversation.hasNewer
    ? undefined
    : conversation.items.findLast((item) => item.kind === "assistant")?.id;
  const forkChat = useForkChat();
  const references = useContext(SupervisorReferences);
  const rowBot = useContext(BotRowsContext)?.botOf;
  const botOf = useMemo(
    () => (rowBot ? (sessionId: string) => rowBot(sessionId)?.botId ?? null : null),
    [rowBot],
  );
  // On a bot's page, the work it sent its workspace chats shows as those chats' rows in its reply
  // groups (see `workRows`), in place of their notices. Hand-offs to other bots keep their rows.
  const botWork = useContext(BotWorkContext);
  const allAgents = useAgents();
  const { deliveries: sentWork } = useSupervisorDeliveries(botWork ? sessionId : null);
  const work = useMemo(
    () =>
      sentWork.filter((delivery) => {
        const worker = allAgents.find((value) => value.id === delivery.sessionId);
        return !!worker && !worker.supervisor;
      }),
    [sentWork, allAgents],
  );
  const timelineItems = useMemo(() => {
    if (!work.length) return conversation.items;
    const sessions = new Set(work.map((delivery) => delivery.sessionId));
    return conversation.items.filter((item) => {
      const notice = noticeSessionId(item);
      return !notice || !sessions.has(notice);
    });
  }, [work, conversation.items]);
  const { view, step } = useTimelineRows(timelineItems, footers.hidden, agent, references, botOf);
  // In a Supervisor's chat, the notice that shows each of its chats as it is now.
  const supervising = !!agent?.supervisor;
  const noticeLatest = useMemo(
    () => (supervising ? latestNotices(conversation.items) : null),
    [supervising, conversation.items],
  );
  const subAgentRows = useMemo(
    () => knownSubAgentRows(conversation.items, conversation.subAgents),
    [conversation.items, conversation.subAgents],
  );
  const runningAgents = agent ? runningSubAgents(subAgentRows, agent) : [];
  const latestPlan = conversation.items.findLast((item) => item.kind === "plan");
  const proposal = conversation.items.findLast(
    (item) => item.kind === "plan" && item.text.trim() && !item.presentation?.steps?.length,
  );
  const canImplement =
    proposal &&
    proposal.status === "completed" &&
    proposal.turnId === agent?.turnId &&
    agent?.settings?.planMode &&
    agent.supportsPlan &&
    !["working", "starting", "needs_input"].includes(agent.status) &&
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes("agent-plan-implementation");
  const active = agent && ["working", "needs_input"].includes(agent.status);
  // Nothing was said yet: the pane is still the start screen.
  const fresh = !!agent && !hasConversation(agent) && !conversation.items.length;
  // A bot's page greets at the top of its empty timeline instead, with the composer docked at the
  // foot as in any chat under way, so the first message moves nothing.
  const welcome = useContext(ChatStartContext);
  const topInset = useContext(ChatTopInsetContext);
  // A new chat has nothing to load.
  const slowLoad = useSlowLoad(conversation.loading === "latest" && !fresh);
  const connected = canEdit && connection?.state.status === "ready";
  const canResume =
    agent &&
    conversation.ready &&
    !conversation.error &&
    !conversation.loading &&
    !conversation.items.length &&
    !conversation.hasEarlier &&
    !conversation.hasNewer &&
    !["starting", "working", "needs_input"].includes(agent.status) &&
    !agent.queue?.length &&
    !agent.pending.length;
  const perform = async (operation: AgentOperation, id = crypto.randomUUID()) => {
    if (!connection) throw new Error("Machine is disconnected");
    const result = await connection.requestAgent(operation, id);
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };
  // Stable across renders so memoized timeline rows only change when forking does.
  const forkAction = useRef<(turnId: string) => void>(() => undefined);
  useLayoutEffect(() => {
    forkAction.current = (turnId) => {
      if (agent) void run(() => forkChat(agent, turnId));
    };
  });
  const forkFrom = useCallback((turnId: string) => forkAction.current(turnId), []);
  const interrupt = () => {
    if (agent?.turnId)
      void run(() => perform({ kind: "interrupt", sessionId, turnId: agent.turnId ?? "" }));
  };
  useEffect(() => {
    if (!visible || !active || !connected || busy || !agent?.turnId) return;
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.repeat ||
        event.isComposing ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      const pane = root.current?.closest("[data-pane-id]");
      if (!pane?.contains(document.activeElement)) return;
      // Escape there closes the sub-agent panel; it must not also stop the turn behind it.
      if (document.activeElement?.closest(".sub-agent-panel")) return;
      // Escape dismisses menus, dialogs and shortcut sequences before stopping a turn.
      if (
        document.querySelector(
          ':is([role="dialog"], [role="alertdialog"], [role="menu"]):not([data-state="closed"])',
        )
      )
        return;
      event.preventDefault();
      // Leave propagation intact so an in-progress dictation is canceled too.
      interrupt();
    };
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  });
  const bot = agent?.supervisor ? botName(connection?.workspace ?? null, agent.projectId) : null;
  const pendingInputs = agent?.pending.map((pending) => (
    <PendingInput
      key={pending.id}
      pending={pending}
      bot={bot}
      item={conversation.items.find((item) => item.id === approvalItemId(pending))}
      disabled={!connected || busy}
      reveal={atBottom}
      onRespond={(value) =>
        run(async () => {
          await perform({ kind: "respond", sessionId, pendingId: pending.id, ...value });
          // What was answered, for the lists that show this chat's finished turn.
          rememberAnswer({ id: sessionId, turnId: pending.turnId }, value.answers);
        })
      }
    />
  ));
  // A chat that could not start without its CLI is explained by the install prompt instead.
  const problem = error ?? (installPrompt ? null : agent?.error);
  const feedback = (
    <>
      {pendingInputs}
      {problem && <ChatError key={problem} error={problem} />}
    </>
  );
  const prompts = (
    <>
      {!compact && feedback}
      <PinnedSubAgents
        agents={runningAgents}
        open={subAgent}
        onOpen={(target) => setSubAgent(target)}
        onClose={() => setSubAgent(null)}
      />
      {latestPlan && <PlanProgress compact item={latestPlan} />}
      {canImplement && (
        <Button
          variant="outline"
          disabled={!connected || busy}
          onClick={() =>
            void run(() =>
              perform({
                kind: "implement-plan",
                sessionId,
                itemId: proposal.id,
                expectedRevision: agent.revision,
              }),
            )
          }
        >
          Implement plan
        </Button>
      )}
      {agent && (
        <AgentAccountPrompt
          agent={agent}
          canEdit={!!connected}
          onInstallPrompt={setInstallPrompt}
        />
      )}
      {agent && <AgentLimitPrompt agent={agent} canEdit={!!connected} />}
    </>
  );
  const composer = agent && (
    <AgentComposer
      key={agent.id}
      agent={agent}
      connected={!!connected && !busy}
      reachable={connection?.state.status === "ready"}
      onSend={latest}
      onInterrupt={interrupt}
      // The phone has no start screen, only the composer to say what a new chat is for.
      placeholder={(start || compact) && fresh ? START_PLACEHOLDER : undefined}
      history={sent}
    />
  );
  const showLive = !!active && !conversation.hasNewer;
  // One live line, after the last row: notices that cut the turn's runs do not add more.
  const liveRow = liveLineRow(view);
  const waitingFor = !active
    ? undefined
    : agent.status !== "needs_input"
      ? undefined
      : agent.pending.some((pending) => pending.kind === "approval")
        ? "Waiting for your approval"
        : "Waiting for your input";
  // Kept by the chat, not the line, so the line moving between runs keeps its words.
  const voice = useLiveVoice(showLive && genericLive(step, waitingFor));
  const liveLine = showLive && (
    <LiveLine step={step} waiting={waitingFor} voice={voice} startedAt={agent.turnStartedAt} />
  );
  // A bot's own chat draws each group of its replies under its name, with its character at the
  // group's foot; the latest group's character acts the turn (Success when it finishes, Error
  // beside its failed line while that is the last thing in the chat), and every other stands
  // still. The Supervisor's chat and workspace chats stay as they are.
  const workspace = connection?.workspace ?? null;
  const ownBot =
    agent?.supervisor && workspace?.bots?.some((item) => item.id === agent.projectId)
      ? agent.projectId
      : null;
  const look = useMemo(
    () => (ownBot ? botLook(workspace, ownBot).appearance : null),
    [ownBot, workspace],
  );
  // The original Supervisor's own chat, on its page: its turn drives the page's floating character
  // instead, and its chat keeps its layout.
  const reportTurn = useContext(SupervisorTurnContext);
  const ownTurn = !ownBot && !!agent?.supervisor && !!reportTurn;
  const [phase, landPhase] = useTurnPhase((!!ownBot || ownTurn) && canDrawCharacter(), agent);
  const turnId = agent?.turnId;
  const turnItems = useMemo(
    () =>
      turnId
        ? conversation.items.filter((item) => item.turnId === turnId && item.kind !== "user")
        : [],
    [turnId, conversation.items],
  );
  const liveState = liveCharacterState({ step, waiting: waitingFor, turnItems });
  const failedLast = (ownBot || ownTurn) && agent?.status === "failed" ? view.at(-1) : undefined;
  const failedRow =
    failedLast?.kind === "system" && failedLast.status === "failed" ? failedLast.id : null;
  const turnState = supervisorTurnState(phase, liveState, !!failedRow);
  useEffect(() => {
    if (ownTurn) reportTurn?.({ state: turnState, land: landPhase });
  }, [ownTurn, reportTurn, turnState, landPhase]);
  useEffect(() => {
    if (ownTurn) return () => reportTurn?.(null);
  }, [ownTurn, reportTurn]);
  const blocks = ownBot ? replyGroups(view, showLive || phase.kind === "success") : null;
  const lastGroup = blocks?.findLast((block) => block.kind === "group");
  const workByGroup = blocks && work.length ? workRows(blocks, work, conversation.items) : null;
  // The live line in a bot's group: the character in the gutter stands for its spinner.
  const groupLive = showLive && (
    <div className="flex min-h-[28px] flex-col justify-center">
      <LiveLine
        lead={canDrawCharacter() ? null : undefined}
        step={step}
        waiting={waitingFor}
        voice={voice}
        startedAt={agent.turnStartedAt}
      />
    </div>
  );
  const itemRow = (item: TimelineEntry, after?: ReactNode, className = "outline-none") => (
    <div
      key={item.id}
      data-message-id={item.id}
      data-message-position={item.position}
      data-user-message={item.kind === "user" ? item.id : undefined}
      tabIndex={item.kind === "user" ? -1 : undefined}
      className={className}
    >
      <TimelineItem
        item={item}
        // While its Success plays, the finished turn's "Worked for" waits.
        workedFor={
          ownBot && phase.kind === "success" && item.turnId === phase.turnId
            ? undefined
            : footers.durations.get(item.id)
        }
        live={!!active && item.turnId === agent.turnId}
        fit={!!ownBot}
        onFork={
          connected &&
          !busy &&
          canFork(agent) &&
          replies.has(item.id) &&
          (agent.controls?.forkFromTurn || item.id === latestReply)
            ? forkFrom
            : undefined
        }
      />
      {after}
    </div>
  );
  const groupCharacter = (latest: boolean, last: TimelineEntry | undefined) => {
    if (!ownBot || !look) return null;
    const state = !latest
      ? undefined
      : phase.kind === "live"
        ? liveState
        : phase.kind === "success"
          ? "success"
          : last && last.id === failedRow
            ? "error"
            : undefined;
    return (
      <GroupCharacter
        botId={ownBot}
        appearance={look}
        state={state}
        onSettle={phase.kind === "success" && latest ? landPhase : undefined}
      />
    );
  };
  // Where the latest group's live line stands: after the run it is on, or alone at the group's
  // foot. Kept once the line goes, so its room closes where it stood.
  const lastItem = lastGroup?.items.at(-1);
  const liveAnchor = lastItem && lastItem.id === liveRow ? lastItem.id : null;
  const [slotAnchor, setSlotAnchor] = useState<string | null>(null);
  if (showLive && liveAnchor !== slotAnchor) setSlotAnchor(liveAnchor);
  const anchor = showLive ? liveAnchor : slotAnchor;
  const slot = (className?: string) => <LiveSlot className={className}>{groupLive}</LiveSlot>;
  const timeline = blocks
    ? blocks.map((block) => {
        if (block.kind === "user") return itemRow(block.item);
        const latest = block === lastGroup;
        const last = block.items.at(-1);
        return (
          <BotReplyGroup key={block.key} name={bot ?? ""} character={groupCharacter(latest, last)}>
            {block.items.map((item, i) =>
              itemRow(
                item,
                latest && item.id === anchor && slot("mt-1"),
                [
                  "outline-none",
                  // Once its turn is over, the last line is at least the character's height,
                  // centred on it.
                  item === last &&
                    !(latest && showLive) &&
                    "flex min-h-[28px] flex-col justify-center",
                  // A turn's own "Worked for" sits close under what it closes, as a reply's does.
                  block.items[i + 1] && isWorkedFor(block.items[i + 1] as TimelineEntry) && "mb-2",
                ]
                  .filter(Boolean)
                  .join(" "),
              ),
            )}
            {workByGroup && <SessionWorkRows rows={workByGroup.get(block.key) ?? []} />}
            {latest && anchor === null && slot()}
          </BotReplyGroup>
        );
      })
    : view.map((item) =>
        itemRow(
          item,
          // The run the turn is on ends in its live line, which becomes its ✓ in place.
          showLive && item.id === liveRow && <div className="mt-1">{liveLine}</div>,
        ),
      );
  return (
    <LatestNoticeContext value={noticeLatest}>
      <SubAgentViewContext value={agent?.controls?.childHistory ? setSubAgent : null}>
        {/* A bot's own conversation shows paths in its own folder from inside it. */}
        <OwnFolderContext value={agent?.supervisor ? agent.directory : null}>
          <div ref={root} className="chat-with-sub-agent relative flex min-h-0 min-w-0 flex-1">
            <div
              // A size container, so the composer can size its text box to the pane, not the window.
              className={`flex min-h-0 min-w-0 flex-1 flex-col ${compact ? "" : "agent-conversation"}`}
              aria-label="Agent conversation"
            >
              <div
                // Beside a composer that fills a very short pane, the messages keep a window to scroll.
                className={`chat-timeline-shell relative flex flex-1 ${compact || fresh ? "min-h-0" : "min-h-12"}`}
              >
                <div
                  ref={scroll}
                  role="log"
                  aria-label="Chat timeline"
                  aria-live="off"
                  // Positioned, so it clips what is placed absolutely inside it (the live line's
                  // screen-reader copy); out past the column's foot, that gave the column a scrollbar.
                  // Its foot leaves room for the fade over it (see `data-chat-bottom-fade`) and the
                  // usual gap, so at the end the last message sits whole above it.
                  className={`chat-scroll selectable relative min-h-0 min-w-0 flex-1 overflow-y-auto ${compact ? "px-3" : "px-[24px]"} pt-4 pb-[calc(24px+var(--spacing)*4)] [overflow-anchor:none] ${HIDE_NATIVE_SCROLLBAR}`}
                  style={topInset ? { paddingTop: topInset } : undefined}
                  onScroll={onScroll}
                >
                  <div className={`mx-auto max-w-chat ${blocks ? BOT_CHAT_GAP : "space-y-5"}`}>
                    {welcome && fresh && <div data-chat-welcome="">{welcome}</div>}
                    {canResume && agent && (
                      <ProviderSwitchNotice agent={agent} disabled={!connected || busy} />
                    )}
                    {agent?.nativeImport &&
                      agent.status === "starting" &&
                      !conversation.items.length &&
                      !conversation.loading && (
                        // A resumed session's history arrives once its CLI has loaded it, as one page.
                        <p className="py-6 text-center text-xs text-muted-foreground" role="status">
                          Loading conversation…
                        </p>
                      )}
                    {(conversation.hasEarlier || slowLoad) && (
                      <div className="h-5 text-center text-xs text-muted-foreground" role="status">
                        {conversation.loading === "earlier"
                          ? "Loading earlier messages…"
                          : slowLoad
                            ? "Loading messages…"
                            : ""}
                      </div>
                    )}
                    {conversation.error && conversation.error.direction !== "newer" && (
                      <HistoryError
                        message={conversation.error.message}
                        onRetry={() =>
                          void conversation.load(conversation.error?.direction ?? "latest")
                        }
                      />
                    )}
                    {timeline}
                    {!blocks && showLive && liveRow === undefined && liveLine}
                    {conversation.hasNewer && (
                      <div className="h-5 text-center text-xs text-muted-foreground" role="status">
                        {conversation.loading === "newer" ? "Loading newer messages…" : ""}
                      </div>
                    )}
                    {conversation.error?.direction === "newer" && (
                      <HistoryError
                        message={conversation.error.message}
                        onRetry={() => void conversation.load("newer")}
                      />
                    )}
                    {compact && feedback}
                  </div>
                </div>
                {/* The timeline runs down to the prompts or the composer and fades out into the page
                  over its last 24px, so no line is cut by a hard edge. */}
                <div
                  aria-hidden="true"
                  data-chat-bottom-fade=""
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[24px] bg-linear-to-t from-background to-transparent"
                />
                {/* Over that fade, once the reader has left the bottom: it takes no room, so it never
                  moves what they are reading. */}
                {!atBottom && (
                  <div
                    data-chat-latest
                    className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center ${compact ? "px-3" : "px-[24px]"}`}
                  >
                    <Button
                      variant="outline"
                      className="pointer-events-auto bg-popover/60 text-popover-foreground shadow-md backdrop-blur-md hover:bg-raised-opaque dark:bg-popover/60 dark:hover:bg-none"
                      onClick={latest}
                    >
                      <ArrowDown className="size-3" />
                      Latest
                    </Button>
                  </div>
                )}
                {/* Its thumb floats over the edge, so the chat never moves when it starts to scroll. */}
                <OverlayScrollbar target={scroll} />
                <MessageNavigation
                  entries={messageIndex.entries}
                  viewport={scroll}
                  onJump={jumpToMessage}
                  loading={messageIndex.loading}
                  error={messageIndex.error}
                  onRetry={messageIndex.retry}
                  hasEarlier={
                    !(
                      connection?.state.status === "ready" &&
                      connection.state.daemon.capabilities?.includes("agent-message-navigation")
                    ) && conversation.hasEarlier
                  }
                  hasNewer={conversation.hasNewer}
                />
              </div>
              {start && fresh && !welcome && <StartHeading provider={agent.provider} />}
              {compact ? (
                <div data-chat-footer className="shrink-0 px-3 pt-2 pb-3">
                  <div className="mx-auto flex min-h-0 w-full max-w-chat flex-col gap-3">
                    <div className="min-h-0 space-y-3 overflow-y-auto empty:hidden">{prompts}</div>
                    {composer}
                  </div>
                </div>
              ) : (
                <>
                  {/*
                   * In a short pane the timeline gives up its room first, then the prompts and notices
                   * above the composer scroll, and the composer stays whole and pinned. When there is
                   * not even room for those, the conversation itself scrolls behind the composer. An
                   * approval may take the timeline's room down to its least, so it shows whole.
                   */}
                  <div className="chat-prompts flex max-h-[max(calc(55cqh-8.5rem),3rem)] min-h-12 shrink overflow-y-auto px-[24px] pt-2 has-[[data-pending-input]]:max-h-[max(calc(100cqh-11.5rem),3rem)] has-[>div:empty]:hidden">
                    <div className="mx-auto h-fit w-full max-w-chat space-y-3">{prompts}</div>
                  </div>
                  <div
                    data-chat-footer
                    className="agent-composer-dock sticky bottom-0 z-10 shrink-0 bg-background px-[24px] pt-2 pb-3"
                  >
                    <div className="mx-auto w-full max-w-chat">{composer}</div>
                  </div>
                </>
              )}
              {start && !welcome && <StartSpace open={fresh}>{fresh && start}</StartSpace>}
            </div>
            {subAgent && (
              <SubAgentPanel
                key={`${subAgent.item.id}:${subAgent.childId}`}
                sessionId={sessionId}
                target={subAgent}
                item={subAgentRows.find((item) => item.id === subAgent.item.id)}
                turnActive={!!active}
                hasConversation={!!agent?.controls?.childHistory}
                onClose={() => setSubAgent(null)}
              />
            )}
          </div>
        </OwnFolderContext>
      </SubAgentViewContext>
    </LatestNoticeContext>
  );
}

/** Most chats open faster than this, and a line that flashes by only looks like a glitch. */
const SLOW_LOAD_MS = 300;
function useSlowLoad(loading: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [loading]);
  return slow;
}

function HistoryError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-center gap-2 text-xs text-destructive">
      {message}
      <Button variant="outline" onClick={onRetry}>
        Retry loading messages
      </Button>
    </div>
  );
}

/**
 * What the timeline shows: `timelineView`, with each run of quiet steps folded into a summary
 * line, and the step the turn in progress is on, which its live line shows. A call an open request
 * names keeps its own card. In Supervisor, runs of answered-request notices fold the same way,
 * and so do runs of one chat's "Finished" rows, down to the latest.
 */
function useTimelineRows(
  items: AgentItem[],
  hidden: ReadonlySet<string>,
  agent: AgentInfo | undefined,
  /** Supervisor's chats, by which its answered-request notices name theirs (none elsewhere). */
  references: readonly SupervisorReference[],
  /** In the original Supervisor's chat, the bot a notice's chat belongs to (none elsewhere). */
  botOf: ((sessionId: string) => string | null) | null = null,
) {
  const status = agent?.status;
  const turnId = agent?.turnId ?? null;
  const pending = agent?.pending;
  return useMemo(() => {
    const view = timelineView(items, hidden);
    const live = status === "working" || status === "needs_input" ? turnId : null;
    const waiting = new Set(pending?.flatMap((p) => (p.sourceItemId ? [p.sourceItemId] : [])));
    const chats = new Set(references.flatMap((ref) => (ref.kind === "Agent" ? [ref.id] : [])));
    // A bot's rows fold by bot (see `botFolds`), not by chat or with other answered requests.
    const known = (id: string) => chats.has(id) && !botOf?.(id);
    const folded = finishedFolds(
      finishedRuns(pausedRuns(answeredRuns(stepGroups(view, live, waiting), known))),
      known,
    );
    return {
      view: botOf ? botFolds(folded, botOf) : folded,
      step: liveStep(view, live, waiting),
    };
  }, [items, hidden, status, turnId, pending, references, botOf]);
}
