import { sessionProjects } from "@concors/protocol";
import {
  SupervisorTurnContext,
  canDrawCharacter,
  liveCharacterState,
  supervisorTurnState,
  useTurnPhase,
} from "@/supervisor/bot-turn-state";
import { useSupervisorName } from "@/supervisor/supervisor-identity";
import { PendingInput } from "./pending-input";
import { approvalItemId } from "./approval-details";
import { AgentAccountPrompt } from "./account-prompt";
import { AgentLimitPrompt } from "./limit-prompt";
import { completedTurnFooters } from "./duration";
import { canFork, forkReplies, useForkChat } from "./fork";
import { useShownThroughQuickSave } from "@/workspace/steady-save";
import { AgentComposer } from "./composer";
import { TurnActivity } from "./turn-activity";
import { BubbleName, TimelineItem } from "./timeline-item";
import { bubblePlaces, bubbleRows, SupervisorBubblesContext } from "./bubbles";
import { useSentAnswers, type SentAnswer } from "@/supervisor/sent-answers";
import { activeTurnPlan, currentToolLabel, supervisorLiveLine } from "./turn-status";
import { TurnStatusDock } from "./turn-status-dock";
import { HIDE_NATIVE_SCROLLBAR, OverlayScrollbar } from "./overlay-scrollbar";
import { activityHeading, activitySteps, groupTurnActivity, isActivityStep } from "./step-groups";
import { answeredRuns } from "@/supervisor/answered-notice";
import {
  finishedFolds,
  finishedRuns,
  noticeFolds,
  withoutCoveredFinishes,
} from "@/supervisor/finished-notice";
import { pausedRuns, queueNeedsReview } from "@/supervisor/paused-notice";
import { SupervisorReferences, type SupervisorReference } from "@/supervisor/reference-context";
import { useViewedAgent } from "@/notifications/context";
import { CompactLayoutContext, PaneVisibilityContext } from "@/components/compact-layout";
import { latestAnswer, LatestAnswerContext } from "@/supervisor/chat-cards";
import { ChatFrameContext } from "./chat-frame";
import { ChatItemsListener } from "./composer-extras";
import { ChatStartContext } from "./start-note";
import { ChatTopInsetContext } from "./top-inset";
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
import { keep, sameList, sameMap, sameSet } from "./stable-rows";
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
  const { popup, page: framePage } = useContext(ChatFrameContext);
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
  const welcome = useContext(ChatStartContext);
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
      <div
        className={`min-h-0 ${welcome ? "flex-none" : "flex-1"}`}
        role="log"
        aria-label="Chat timeline"
      />
      {(start || welcome) && (
        <StartHeading
          provider={provider ?? startingProvider}
          listing={choosesProvider && !providers && !error}
        />
      )}
      <div
        className={`shrink-0 pt-2 ${popup ? "px-3.5 pb-3.5" : "px-[24px] pb-3"} ${compact ? "" : `agent-composer-dock sticky bottom-0 ${popup && !framePage ? "bg-popover" : "bg-background"}`}`}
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
              placeholder={
                framePage?.placeholder ?? (start || compact ? START_PLACEHOLDER : "Reply…")
              }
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
      {start && !welcome && <StartSpace open>{start}</StartSpace>}
    </div>
  );
}

/** The heading says what the start screen is for, so its prompt box asks more briefly. */
const START_PLACEHOLDER = "Ask anything…";

/** Above the start screen's prompt box: the mark of the provider its chip has selected. */
function StartHeading({ provider, listing }: { provider: string | null; listing?: boolean }) {
  const welcome = useContext(ChatStartContext);
  // The Supervisor's welcome fills the room above the composer, which stays at the foot of the
  // pane, and sits in the middle of it: no band left under the composer.
  if (welcome)
    return (
      <div className="start-heading flex min-h-0 flex-1 flex-col justify-center overflow-y-auto px-[24px] py-2">
        <div className="mx-auto w-full max-w-chat">{welcome}</div>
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
  // In the Supervisor's popup: even edges to the popup's own, on its surface (see ChatFrameContext).
  const { popup, page: framePage } = useContext(ChatFrameContext);
  const side = compact ? "px-3" : popup ? "px-5" : "px-[24px]";
  const paneVisible = useContext(PaneVisibilityContext);
  const visible = useTabVisible() && paneVisible;
  useViewedAgent(sessionId, visible);
  const connection = useContext(TerminalConnectionContext);
  const agent = useAgents().find((a) => a.id === sessionId);
  const conversation = useConversation(sessionId);
  // The Supervisor works out its reply suggestion from what this chat has loaded.
  const hearItems = useContext(ChatItemsListener);
  useEffect(() => hearItems?.(conversation.items), [hearItems, conversation.items]);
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
  const replies = useMemo(
    () => keep(conversation.history, "replies", forkReplies(conversation.items), sameSet),
    [conversation.history, conversation.items],
  );
  const sent = useMemo(
    () => keep(conversation.history, "sent", sentPrompts(conversation.items), sameList),
    [conversation.history, conversation.items],
  );
  const latestReply = conversation.hasNewer
    ? undefined
    : conversation.items.findLast((item) => item.kind === "assistant")?.id;
  const forkChat = useForkChat();
  const references = useContext(SupervisorReferences);
  const view = useTimelineRows(conversation.items, agent, references);
  // The Supervisor's chat as bubbles, with what the person answered from its popup as their own.
  const bubbles = useContext(SupervisorBubblesContext);
  const sentAnswers = useSentAnswers();
  const shown = useMemo(
    () =>
      bubbles
        ? withSentAnswers(view, sentAnswers, conversation.items, conversation.hasNewer)
        : view,
    [bubbles, view, sentAnswers, conversation.items, conversation.hasNewer],
  );
  // The Supervisor's newest answer, the only one that keeps its chat cards.
  const answer = useMemo(() => latestAnswer(view), [view]);
  // Supervisor's updates sit closer to each other than to messages, as rows do.
  const tight = useMemo(
    () =>
      new Set(
        view.flatMap((item, index) =>
          isNotice(item) && isNotice(view[index + 1]) ? [item.id] : [],
        ),
      ),
    [view],
  );
  const activityByTurn = useMemo(
    () => new Map(view.flatMap((row) => (row.activity ? [[row.turnId, row.id] as const] : []))),
    [view],
  );
  const footers = useMemo(
    () =>
      keep(
        conversation.history,
        "footers",
        completedTurnFooters(conversation.items, activityByTurn),
        (a, b) =>
          sameMap(a.durations, b.durations) &&
          sameSet(a.hidden, b.hidden) &&
          sameSet(a.interrupted, b.interrupted),
      ),
    [conversation.history, conversation.items, activityByTurn],
  );
  // As bubbles: each message's place in its group, and the turns whose fold carries the name and
  // time of the group their reply starts, over the fold rather than under it.
  const { places, headings, under } = useMemo(() => {
    const none = { places: null, headings: new Map<string, string>(), under: new Set<string>() };
    if (!bubbles) return none;
    const placed = bubblePlaces(bubbleRows(shown, footers.hidden));
    const headed = new Map<string, string>();
    const below = new Set<string>();
    shown.forEach((entry, index) => {
      if (!entry.activity || !activityHeading(entry.activity, footers.durations.get(entry.id)))
        return;
      // The group's first message: in the turn's activity, or the reply right after it.
      const inside = entry.activity.find((row) => placed.get(row.id)?.first);
      const next = shown[index + 1];
      const start = inside ?? (next && !next.activity ? next : undefined);
      const place = start && placed.get(start.id);
      if (!start || !place?.first) return;
      headed.set(entry.id, place.at);
      placed.set(start.id, { ...place, named: false });
      if (!inside) below.add(start.id);
    });
    return { places: placed, headings: headed, under: below };
  }, [bubbles, shown, footers.hidden, footers.durations]);
  const subAgentRows = useMemo(
    () => knownSubAgentRows(conversation.items, conversation.subAgents),
    [conversation.items, conversation.subAgents],
  );
  const pinnedAgents = agent ? runningSubAgents(subAgentRows, agent) : [];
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
  // An empty chat with a welcome shows it above the composer, on a phone too.
  const welcome = useContext(ChatStartContext);
  const welcomed = !!welcome && fresh;
  const topInset = useContext(ChatTopInsetContext);
  // A new chat has nothing to load.
  const slowLoad = useSlowLoad(conversation.loading === "latest" && !fresh);
  const connected = canEdit && connection?.state.status === "ready";
  const reachable = connection?.state.status === "ready";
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
  const supervisorName = useSupervisorName();
  const pendingInputs = agent?.pending.map((pending) => (
    <PendingInput
      key={pending.id}
      pending={pending}
      asker={agent?.supervisor ? supervisorName : undefined}
      item={conversation.items.find((item) => item.id === approvalItemId(pending))}
      disabled={!connected || busy}
      reveal={atBottom}
      onRespond={(value) =>
        run(() => perform({ kind: "respond", sessionId, pendingId: pending.id, ...value }))
      }
    />
  ));
  // A chat that could not start without its CLI is explained by the install prompt instead.
  const problem = error ?? (installPrompt ? null : agent?.error);
  const feedback = (
    <>
      {pendingInputs}
      {problem && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
    </>
  );
  const prompts = (
    <>
      {!compact && feedback}
      <PinnedSubAgents
        agents={pinnedAgents}
        open={subAgent}
        onOpen={(target) => setSubAgent(target)}
        onClose={() => setSubAgent(null)}
      />
      {!active && latestPlan && <PlanProgress compact item={latestPlan} />}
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
      {/* They hide only while the machine is not ready, not while a workspace change saves:
          their buttons ask the machine about accounts and touch nothing a save could race. */}
      {agent && (
        <AgentAccountPrompt agent={agent} canEdit={reachable} onInstallPrompt={setInstallPrompt} />
      )}
      {agent && <AgentLimitPrompt agent={agent} canEdit={reachable} />}
    </>
  );
  const composer = agent && (
    <AgentComposer
      key={agent.id}
      agent={agent}
      connected={!!connected && !busy}
      reachable={connection?.state.status === "ready"}
      // The draft is kept on this device, so typing goes on while the machine reconnects and while
      // a workspace change (a resize, a new tab) is saving; only sending waits, through `connected`.
      writable={!busy}
      onSend={latest}
      onInterrupt={interrupt}
      // The phone has no start screen, only the composer to say what a new chat is for.
      placeholder={
        framePage?.placeholder ?? ((start || compact) && fresh ? START_PLACEHOLDER : undefined)
      }
      history={sent}
    />
  );
  const waitingFor = !active
    ? undefined
    : agent.status !== "needs_input"
      ? undefined
      : agent.pending.some((pending) => pending.kind === "approval")
        ? "Waiting for your approval"
        : "Waiting for your input";
  // The Supervisor's own chat, on its page: its turn drives the character at the top of the page,
  // and its chat keeps its layout.
  const reportTurn = useContext(SupervisorTurnContext);
  const ownTurn = !!agent?.supervisor && !!reportTurn;
  const [phase, landPhase] = useTurnPhase(ownTurn && canDrawCharacter(), agent);
  const turnId = agent?.turnId;
  const turnItems = useMemo(
    () =>
      ownTurn && turnId
        ? conversation.items.filter((item) => item.turnId === turnId && item.kind !== "user")
        : [],
    [ownTurn, turnId, conversation.items],
  );
  // The step the turn is on: its running tool call, as the live line names it.
  const step = active
    ? conversation.turnStatus.findLast(
        (item) => item.turnId === turnId && item.status === "running" && item.kind === "tool",
      )
    : undefined;
  const liveState = liveCharacterState({ step, waiting: waitingFor, turnItems });
  // The Supervisor's own live line names chats as the sidebar does.
  const everyAgent = useAgents();
  const nameOfChat = useCallback(
    (id: string) => {
      const chat = everyAgent.find((candidate) => candidate.id === id);
      return chat ? chat.paneName || chat.tabName || chat.name : undefined;
    },
    [everyAgent],
  );
  const failedLast = ownTurn && agent?.status === "failed" ? view.at(-1) : undefined;
  const failedRow = failedLast?.kind === "system" && failedLast.status === "failed";
  const turnState = supervisorTurnState(phase, liveState, failedRow);
  useEffect(() => {
    if (ownTurn) reportTurn?.({ state: turnState, land: landPhase });
  }, [ownTurn, reportTurn, turnState, landPhase]);
  useEffect(() => {
    if (ownTurn) return () => reportTurn?.(null);
  }, [ownTurn, reportTurn]);
  const statusDock = active && (
    <TurnStatusDock
      key={agent.turnId}
      plan={activeTurnPlan(conversation.turnStatus, agent.turnId)}
      tool={currentToolLabel(conversation.turnStatus, agent.turnId)}
      waiting={waitingFor}
      startedAt={agent.turnStartedAt}
      compact={compact}
      said={ownTurn ? supervisorLiveLine(step, nameOfChat, !!waitingFor) : undefined}
    />
  );
  const forkReady = connected && !busy && !!agent && canFork(agent);
  // A quick workspace save leaves the fork button in place, unusable, rather than hiding it.
  const forkShown = useShownThroughQuickSave(forkReady);
  // Stable while its inputs are, so a turn whose rows did not change skips rendering.
  const renderRow = useCallback(
    (item: TimelineEntry) => {
      if (footers.hidden.has(item.id)) return null;
      const place = places?.get(item.id);
      // As bubbles: a group's messages close together, groups and the person's messages further
      // apart, and the rows between them in line with the bubbles, past the Supervisor's mark.
      const spacing = !places
        ? tight.has(item.id)
          ? "mb-3.5"
          : ""
        : place
          ? place.first
            ? place.named
              ? "mt-6"
              : under.has(item.id)
                ? "-mt-3.5"
                : ""
            : place.close
              ? "-mt-4"
              : ""
          : item.kind === "user"
            ? "mt-6"
            : isActivityStep(item)
              ? ""
              : "pl-7";
      return (
        <div
          key={item.id}
          data-message-id={item.id}
          data-message-position={item.position}
          data-user-message={item.kind === "user" ? item.id : undefined}
          tabIndex={item.kind === "user" ? -1 : undefined}
          className={`outline-none ${spacing}`}
        >
          <TimelineItem
            item={item}
            workedFor={footers.durations.get(item.id)}
            live={!!active && item.turnId === agent.turnId}
            animate={false}
            // A turn still running has not said its last word yet.
            final={replies.has(item.id) && !(active && item.turnId === agent.turnId)}
            onFork={
              forkShown &&
              agent &&
              replies.has(item.id) &&
              (agent.controls?.forkFromTurn || item.id === latestReply)
                ? forkFrom
                : undefined
            }
            forkDisabled={!forkReady}
            bubble={place}
          />
        </div>
      );
    },
    [
      footers,
      active,
      agent,
      forkShown,
      forkReady,
      replies,
      latestReply,
      forkFrom,
      tight,
      places,
      under,
    ],
  );
  return (
    <SubAgentViewContext value={agent?.controls?.childHistory ? setSubAgent : null}>
      <div ref={root} className="chat-with-sub-agent relative flex min-h-0 min-w-0 flex-1">
        <div
          // A size container, so the composer can size its text box to the pane, not the window.
          className={`flex min-h-0 min-w-0 flex-1 flex-col ${compact ? "" : "agent-conversation"}`}
          aria-label="Agent conversation"
          data-chat-frame={popup ? "popup" : undefined}
        >
          <div
            // Beside a composer that fills a very short pane, the messages keep a window to scroll.
            className={`chat-timeline-shell relative flex ${welcomed ? "flex-none" : "flex-1"} ${compact || fresh ? "min-h-0" : "min-h-12"}`}
          >
            <div
              ref={scroll}
              role="log"
              aria-label="Chat timeline"
              aria-live="off"
              className={`chat-scroll selectable relative min-h-0 min-w-0 flex-1 overflow-y-auto ${side} pt-4 pb-6 [overflow-anchor:none] ${HIDE_NATIVE_SCROLLBAR}`}
              style={topInset ? { paddingTop: topInset } : undefined}
              onScroll={onScroll}
            >
              <div className="mx-auto max-w-chat space-y-5">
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
                <LatestAnswerContext value={answer}>
                  {shown.map((item) =>
                    item.activity ? (
                      <TurnActivity
                        key={item.id}
                        item={item}
                        history={conversation.history}
                        rows={item.activity}
                        duration={footers.durations.get(item.id)}
                        interrupted={footers.interrupted.has(item.id)}
                        renderRow={renderRow}
                        inset={bubbles}
                        heading={
                          headings.has(item.id) && <BubbleName at={headings.get(item.id) ?? ""} />
                        }
                      />
                    ) : (
                      renderRow(item)
                    ),
                  )}
                </LatestAnswerContext>
                {/* As bubbles, what the Supervisor is doing reads right under its last message. */}
                {bubbles && statusDock && <div className="pl-7">{statusDock}</div>}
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
            {/* Its thumb floats over the edge, so the chat never moves when it starts to scroll. On
                the Supervisor's page, whose column sits in the middle of the window, no bar shows:
                it scrolls by wheel, trackpad and keys alone. */}
            {!framePage && <OverlayScrollbar target={scroll} />}
            <MessageNavigation
              // The Supervisor's page and sheet browse messages from their header's button alone:
              // a rail beside its bubbles read as a stray mark.
              rail={!bubbles}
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
            {/*
             * Floats over the timeline's faded foot, just above the prompts and composer, so
             * showing it never takes room from the timeline or moves what the reader is on.
             */}
            {!atBottom && (
              <div
                data-chat-latest
                className={`pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center ${side}`}
              >
                {/* The tooltip's glass: translucent, so the blur behind the label shows. */}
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
          </div>
          {(start || welcomed) && fresh && <StartHeading provider={agent.provider} />}
          {compact ? (
            <div data-chat-footer className="shrink-0 px-3 pb-3">
              <div className="mx-auto flex min-h-0 w-full max-w-chat flex-col gap-3">
                <div className="min-h-0 space-y-3 overflow-y-auto empty:hidden">{prompts}</div>
                {!bubbles && statusDock}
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
              {/* In the popup, the notices and the composer sit as far from its sides as the
                  composer from its foot, on the popup's own surface. */}
              <div
                className={`chat-prompts flex max-h-[max(calc(55cqh-8.5rem),3rem)] min-h-12 shrink overflow-y-auto pb-2 has-[[data-pending-input]]:max-h-[max(calc(100cqh-11.5rem),3rem)] has-[>div:empty]:hidden ${popup ? "px-3.5" : "px-[24px]"}`}
              >
                <div className="mx-auto h-fit w-full max-w-chat space-y-3">{prompts}</div>
              </div>
              <div
                data-chat-footer
                className={`agent-composer-dock sticky bottom-0 z-10 shrink-0 ${popup ? `${framePage ? "bg-background" : "bg-popover"} px-3.5 pb-3.5` : "bg-background px-[24px] pb-3"}`}
              >
                <div className="mx-auto w-full max-w-chat space-y-2">
                  {!bubbles && statusDock}
                  {composer}
                </div>
              </div>
            </>
          )}
          {start && !welcomed && <StartSpace open={fresh}>{fresh && start}</StartSpace>}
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
    </SubAgentViewContext>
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
 * What the timeline shows: `timelineView`, with each turn's activity grouped and approvals attached
 * first, so outstanding requests stay reachable. In Supervisor, runs of answered-request notices
 * fold, and so do runs of its chats' result rows, down to the latest.
 */
function useTimelineRows(
  items: AgentItem[],
  agent: AgentInfo | undefined,
  references: readonly SupervisorReference[],
) {
  const pending = agent?.pending;
  const supervisor = !!agent?.supervisor;
  // The chats whose paused queue waits on the person, as text: agents change far more often.
  const agents = useAgents();
  const review = references.length
    ? agents.flatMap((a) => (queueNeedsReview(a) ? [a.id] : [])).join(" ")
    : "";
  return useMemo(() => {
    const waiting = new Set(
      pending?.flatMap((request) => (request.sourceItemId ? [request.sourceItemId] : [])),
    );
    const chats = new Set(references.flatMap((ref) => (ref.kind === "Agent" ? [ref.id] : [])));
    const reviews = new Set(review.split(" "));
    const known = (id: string) => chats.has(id);
    // Chats by the name the Supervisor gives them in what it says.
    const names = new Map(
      references.flatMap((ref) => (ref.kind === "Agent" ? [[ref.id, ref.label] as const] : [])),
    );
    const rows = activitySteps(timelineView(items, undefined, supervisor), waiting);
    const marked = finishedRuns(pausedRuns(rows));
    return groupTurnActivity(
      // The Supervisor gives answers, not a raw feed: its own conversation folds every run of its
      // update rows (see `noticeFolds`).
      supervisor
        ? withoutCoveredFinishes(noticeFolds(marked), (id) => names.get(id))
        : answeredRuns(
            finishedFolds(marked, known, (id) => reviews.has(id)),
            known,
          ),
    );
  }, [items, pending, supervisor, references, review]);
}

/** One of Supervisor's updates about a chat it watches, or a fold of them. */
function isNotice(item: TimelineEntry | undefined) {
  return (
    !!item &&
    (!!item.answered || !!item.earlierResults || (item.kind === "system" && !!item.origin))
  );
}

/**
 * The person's answers from the Needs you popup, as their own messages among the Supervisor's, each
 * where it was sent. Only those within the loaded messages: one sent before the first loaded, or
 * after the last while newer ones wait to load, shows once its place is loaded.
 */
function withSentAnswers(
  view: TimelineEntry[],
  answers: readonly SentAnswer[],
  items: readonly AgentItem[],
  hasNewer: boolean,
): TimelineEntry[] {
  const from = items[0]?.createdAt;
  const to = hasNewer ? items.at(-1)?.createdAt : undefined;
  const placed = answers.filter((answer) => from && answer.at >= from && (!to || answer.at <= to));
  if (!placed.length) return view;
  const rows = [...view];
  for (const answer of placed) {
    const row: TimelineEntry = {
      id: `sent-answer:${answer.id}`,
      sessionId: items[0]?.sessionId ?? "",
      turnId: "",
      position: 0,
      revision: 0,
      kind: "user",
      title: "",
      text: answer.text,
      detail: "",
      status: "completed",
      createdAt: answer.at,
    };
    const next = rows.findIndex((entry) => entry.createdAt > answer.at);
    rows.splice(next < 0 ? rows.length : next, 0, row);
  }
  return rows;
}
