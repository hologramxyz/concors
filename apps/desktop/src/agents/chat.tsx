import { sessionProjects } from "@concors/protocol";
import { PendingInput } from "./pending-input";
import { approvalItemId } from "./approval-details";
import { AgentAccountPrompt } from "./account-prompt";
import { AgentLimitPrompt } from "./limit-prompt";
import { completedTurnFooters } from "./duration";
import { canFork, forkReplies, useForkChat } from "./fork";
import { useShownThroughQuickSave } from "@/workspace/steady-save";
import { AgentComposer } from "./composer";
import { AgentModePicker } from "./agent-mode-picker";
import { AgentDraftScopeContext, usePendingPrompt } from "./draft";
import { TimelineItem } from "./timeline-item";
import { bubbleSpots, foldKey } from "./bubble-groups";
import { SendingBubble } from "./bubble-message";
import { ChatBotContext, type ChatBot } from "./chat-bot";
import { ArrivalsContext, useArrivals } from "@/team/arrivals";
import { BubbleWorking, TimeDivider } from "@/team/bot-bubbles";
import { AVATAR_COLUMN } from "@/team/bubble-classes";
import { cn } from "cn";
import { TurnActivity } from "./turn-activity";
import { activeTurnPlan, currentToolLabel } from "./turn-status";
import { TurnStatusDock } from "./turn-status-dock";
import { HIDE_NATIVE_SCROLLBAR, OverlayScrollbar } from "./overlay-scrollbar";
import { activitySteps, groupTurnActivity } from "./step-groups";
import { useViewedAgent } from "@/notifications/context";
import { CompactLayoutContext, PaneVisibilityContext } from "@/components/compact-layout";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowUp, Bot, Brain, MessageSquare, Mic, Plus } from "lucide-react";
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
import { cardFor, lookUpCards, useCardLookups } from "./mcp-app-views";
import { PlanProgress } from "./plan-progress";
import { MachineReachableContext, useAgents, WelcomePromptContext } from "./context";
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
import { sameTurnFiles, turnFiles } from "./turn-files";
import {
  knownSubAgentRows,
  rowsShownPinned,
  runningSubAgents,
  withEarlierSteps,
} from "./running-sub-agents";
import {
  PinnedRowsContext,
  SubAgentStepsContext,
  SubAgentViewContext,
  type SubAgentTarget,
} from "./sub-agent-context";
import { ChangesPanel } from "@/changes/changes-panel";
import { PageBesideContext, setPageBeside, usePageBeside } from "./page-beside";
import { PagePanel } from "./page-panel";
import type { PageToOpen } from "@/files/context";
import { pageTabs } from "@/tauri/open-page";
import { setChangesOpen, useChangesOpen } from "@/changes/open";
import { SubAgentPanel } from "./sub-agent-view";
import { EdgeFade } from "@/components/ui/edge-fade";
import { JumpToLatest } from "@/components/ui/jump-to-latest";
import { SidePanelPresence } from "@/components/ui/side-panel";
import { Reveal, RevealList } from "@/components/ui/reveal";
import { contentOpacity, duration, move } from "@/lib/motion";
import { FloatingAgentHeader } from "@/components/ui/floating-agent-header";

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
  const welcome = useContext(WelcomePromptContext);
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
        <p role="alert" className="shrink-0 px-ds-6 pt-3 text-xs text-destructive">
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
      className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${compact ? "" : "agent-conversation"}`}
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
        className={`shrink-0 px-ds-6 pt-2 pb-3 ${compact ? "" : "agent-composer-dock sticky bottom-0 bg-background"}`}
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
            className={`rounded-2xl border bg-background p-2 ${compact ? (start ? "agent-composer-form shadow-sm" : "") : "agent-composer-form"}`}
          >
            <textarea
              data-agent-composer
              aria-label="Preparing agent"
              value={welcome?.paneId === node.id ? welcome.message : ""}
              placeholder={start || compact ? START_PLACEHOLDER : "Reply…"}
              disabled
              rows={1}
              className={`agent-composer-input block w-full resize-none bg-transparent outline-none ${compact ? "min-h-16 px-3 py-3" : "ds-composer-text"} ${start ? "max-h-[min(40cqh,26rem)]" : ""}`}
            />
            {start && !asking && (
              <StartToolbar
                provider={provider ?? startingProvider}
                directory={node.directory ?? project.directory}
              />
            )}
            {asking && (
              <div
                className={`flex items-center gap-1 ${compact ? "px-1" : "agent-composer-toolbar"}`}
              >
                <ControlPicker
                  label="Providers"
                  showValue
                  value={provider ?? ""}
                  selectedLabel={
                    provider
                      ? (providers?.find((p) => p.id === provider)?.label ?? provider)
                      : "Select a provider"
                  }
                  icon={<Bot className="size-ds-icon-sm" />}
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
function StartHeading({
  provider,
  listing,
  leaving = false,
}: {
  provider: string | null;
  listing?: boolean;
  /** Fades where it is, with no room of its own, while the prompt box goes down. */
  leaving?: boolean;
}) {
  const heading = useRef<HTMLDivElement>(null);
  const top = useRef(0);
  useLayoutEffect(() => {
    const own = heading.current;
    const pane = own?.offsetParent;
    if (!own || !pane) return;
    if (leaving) {
      own.style.top = `${top.current}px`;
      return move(duration("slow"), (_, time) => {
        own.style.opacity = String(contentOpacity(false, time, 1));
      });
    }
    const measure = () => {
      top.current = own.offsetTop;
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(own);
    resized.observe(pane);
    return () => resized.disconnect();
  }, [leaving]);
  return (
    // 48px to the prompt box, less the 8px its footer already pads above it.
    <div
      ref={heading}
      inert={leaving}
      className={`${leaving ? "pointer-events-none absolute inset-x-0 z-10" : ""} start-heading flex shrink-0 flex-col items-center gap-3 px-ds-6 pt-2 pb-ds-10 text-center text-muted-foreground`}
    >
      <span className="start-heading-icon flex">
        {provider ? (
          <ProviderIcon provider={provider} size={32} />
        ) : listing ? (
          <MessageSquare className="invisible size-ds-icon-empty" aria-hidden="true" />
        ) : (
          <MessageSquare className="size-ds-icon-empty" aria-hidden="true" />
        )}
      </span>
      <h2 className="text-xl font-medium text-foreground">What should we build?</h2>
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
    <div inert className="agent-composer-toolbar flex items-center gap-1">
      <div className="agent-composer-controls">
        <button type="button" aria-label="Attach files" className="agent-control">
          <Plus className="size-ds-icon-sm" />
        </button>
        {like && (
          <>
            <StartModelControls agent={like} />
            <AgentModePicker
              agent={like}
              fallback={latest?.controls}
              disabled
              onSelect={ignoreSelection}
            />
          </>
        )}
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
            <Mic className="size-ds-icon-sm" />
          </button>
        </div>
        <button
          type="button"
          disabled
          aria-label="Send"
          className="rounded-lg bg-primary p-2 text-primary-foreground disabled:opacity-30"
        >
          <ArrowUp className="size-ds-icon-sm" />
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
          icon={<Brain className="size-ds-icon-sm" />}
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
function StartSpace({
  open,
  onClosed,
  children,
}: {
  open: boolean;
  onClosed?: () => void;
  children: ReactNode;
}) {
  const space = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(true);
  // From the height it had, rather than its share of what is left: the heading goes at the same
  // moment, and a share of more room would first push the prompt box up.
  const height = useRef(0);
  const closed = useRef(onClosed);
  useLayoutEffect(() => {
    closed.current = onClosed;
  });
  useLayoutEffect(() => {
    const own = space.current;
    if (!own) return;
    const inner = own.firstElementChild;
    own.inert = !open;
    if (open) {
      const measure = () => {
        height.current = own.getBoundingClientRect().height;
      };
      measure();
      const resized = new ResizeObserver(measure);
      resized.observe(own);
      return () => resized.disconnect();
    }
    const full = height.current;
    height.current = 0;
    if (!full) {
      closed.current?.();
      return;
    }
    // What is in it keeps its size, so nothing in it moves on its way out.
    if (inner instanceof HTMLElement) inner.style.height = `${full}px`;
    const pixel = 1 / devicePixelRatio;
    return move(
      duration("slow"),
      (progress, time) => {
        own.style.flex = `0 0 ${Math.round((full * (1 - progress)) / pixel) * pixel}px`;
        if (inner instanceof HTMLElement)
          inner.style.opacity = String(contentOpacity(false, time, 1));
      },
      () => {
        own.style.flex = "";
        if (inner instanceof HTMLElement) inner.style.cssText = "";
        closed.current?.();
      },
    );
  }, [open]);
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
      className={`start-space min-h-0 basis-0 overflow-hidden px-ds-6 ${open ? "grow-[1.5]" : "grow-0"} ${room ? "" : "hidden"}`}
    >
      <div className="mx-auto h-full max-w-chat">{children}</div>
    </div>
  );
}

/** Its share of the room left over, against the timeline's 1 to its 1.5. */
const START_SPACE_SHARE = 0.6;
const START_ROW_HEIGHT = 36;
/** FloatingAgentHeader says how far down it reaches; what is brought into view stops clear of the fade. */
const UNDER_AGENT_HEADER = {
  paddingTop: "var(--agent-header-height)",
  scrollPaddingTop: "calc(var(--agent-header-height) + var(--ds-space-8))",
};

export function Chat({
  sessionId,
  canEdit,
  start,
  welcome,
  agentHeader,
  bot,
}: {
  sessionId: string;
  canEdit: boolean;
  start?: ReactNode;
  welcome?: ReactNode;
  /** The agent's avatar and name, floating over the timeline's top; messages scroll under it. */
  agentHeader?: ReactNode;
  /** The bot this conversation is with: its messages and yours are bubbles. */
  bot?: ChatBot;
}) {
  const compact = useContext(CompactLayoutContext);
  const paneVisible = useContext(PaneVisibilityContext);
  const visible = useTabVisible() && paneVisible;
  useViewedAgent(sessionId, visible);
  const connection = useContext(TerminalConnectionContext);
  const agent = useAgents().find((a) => a.id === sessionId);
  const conversation = useConversation(sessionId);
  const pending = usePendingPrompt(useContext(AgentDraftScopeContext) ?? connection, sessionId);
  // The timeline event can beat the receipt. Match the daemon's ID even for identical prompts.
  const pendingId =
    pending && `${pending.operation.kind === "steer" ? "steer" : "prompt"}:${pending.id}`;
  const outgoing =
    pending && !conversation.hasNewer && !conversation.items.some((item) => item.id === pendingId)
      ? pending.draft
      : null;
  // Which messages are new at the foot (team/arrivals.ts): a reply among them is written out, and in
  // a bot's conversation they fade and rise in. A reset window (a jump through history) opens afresh.
  const arrivals = useArrivals(sessionId + ":" + conversation.reset, conversation.ready);
  arrivals.follow(!conversation.hasNewer);
  if (bot && outgoing && pendingId) arrivals.shown(pendingId);
  const [busy, setBusy] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subAgent, setSubAgent] = useState<SubAgentTarget | null>(null);
  // The turn whose tasks the reader shut. The dock moves above a question and back, which mounts
  // it again, and the tasks stay as they were left.
  const changesOpen = useChangesOpen(sessionId);
  const pageBeside = usePageBeside(sessionId);
  // One panel at a time: the latest asked for is the one shown.
  useEffect(() => {
    if (changesOpen && sessionId) setPageBeside(sessionId, null);
  }, [changesOpen, sessionId]);
  // The page is held whole in memory: it goes when the chat does, and a chat opens without it.
  useEffect(() => () => setPageBeside(sessionId, null), [sessionId]);
  const pageBesideContext = useMemo(
    () =>
      pageTabs && sessionId
        ? {
            shown: pageBeside?.id ?? null,
            open: (page: PageToOpen) => {
              setSubAgent(null);
              setChangesOpen(sessionId, false);
              setPageBeside(sessionId, page);
            },
          }
        : null,
    [sessionId, pageBeside?.id],
  );
  const [tasksShut, setTasksShut] = useState<string | null>(null);
  // Where the queued messages show while a question is up: above it, so it stays on the composer.
  const [queueHost, setQueueHost] = useState<HTMLElement | null>(null);
  const promptsRef = useRef<HTMLDivElement>(null);
  // On a short phone screen the list above the composer scrolls: a new question is its last row.
  const asked = agent?.pending.length ?? 0;
  useLayoutEffect(() => {
    const list = promptsRef.current;
    if (!asked || !list) return;
    // The question opens over a moment, so the list follows it down as it grows, until the reader
    // touches the list: what they open or scroll to then stays where they put it.
    const follow = () => (list.scrollTop = list.scrollHeight);
    follow();
    const grown = new ResizeObserver(follow);
    for (const row of list.children) grown.observe(row);
    const stop = new AbortController();
    const theirs = () => grown.disconnect();
    for (const touch of ["pointerdown", "wheel", "keydown"] as const)
      list.addEventListener(touch, theirs, { signal: stop.signal, passive: true });
    return () => {
      grown.disconnect();
      stop.abort();
    };
  }, [asked]);
  const root = useRef<HTMLDivElement>(null);
  const { scroll, onScroll, atBottom, latest, jumpToMessage, historyInput } = useConversationScroll(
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
  const view = useTimelineRows(conversation.items, agent);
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
  const edited = useMemo(
    () => keep(conversation.history, "turnFiles", turnFiles(conversation.items), sameTurnFiles),
    [conversation.history, conversation.items],
  );
  // A bot's conversation is bubble chat: where each row sits among the bubbles.
  const bubbles = !!bot;
  const spots = useMemo(
    () => (bubbles ? bubbleSpots(view, footers.hidden) : null),
    [bubbles, view, footers.hidden],
  );
  const subAgentRows = useMemo(
    () => withEarlierSteps(knownSubAgentRows(conversation.items, conversation.subAgents)),
    [conversation.items, conversation.subAgents],
  );
  const subAgentSteps = useMemo(
    () => new Map(subAgentRows.map((row) => [row.id, row.presentation?.activity ?? []])),
    [subAgentRows],
  );
  const pinnedAgents = agent ? runningSubAgents(subAgentRows, agent) : [];
  // A sub-agent in the strip is not also a row in the timeline: one place says it is working.
  const pinnedKey = JSON.stringify([...rowsShownPinned(subAgentRows, pinnedAgents)]);
  const pinnedRows = useMemo(
    () => new Map(JSON.parse(pinnedKey) as [string, string[]][]),
    [pinnedKey],
  );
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
  const fresh = !!agent && !pending && !hasConversation(agent) && !conversation.items.length;
  // The first message lets the composer down to the foot of the pane (StartSpace).
  const [wasFresh, setWasFresh] = useState(fresh);
  const [landing, setLanding] = useState(false);
  if (wasFresh !== fresh) {
    setWasFresh(fresh);
    setLanding(!fresh && !!start && !compact);
  }
  // A new chat has nothing to load.
  const slowLoad = useSlowLoad(conversation.loading === "latest" && !fresh);
  const reachable = useContext(MachineReachableContext) && connection?.state.status === "ready";
  const connected = canEdit && reachable;
  const canResume =
    agent &&
    !pending &&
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
      // Escape there closes the sub-agent or page panel; it must not also stop the turn behind it.
      if (
        document.activeElement?.closest(".sub-agent-panel, .page-panel, [data-side-panel-header]")
      )
        return;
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
  const pendingInputs = (agent?.pending ?? []).map((pending) => (
    <div key={pending.id} className="pb-2">
      <PendingInput
        paged
        chatAgent={agent}
        pending={pending}
        item={conversation.items.find((item) => item.id === approvalItemId(pending))}
        disabled={!connected || busy}
        reveal={atBottom}
        onRespond={(value) =>
          run(() => perform({ kind: "respond", sessionId, pendingId: pending.id, ...value }))
        }
      />
    </div>
  ));
  // A chat that could not start without its CLI is explained by the install prompt instead.
  // A plan limit is told by the provider's own reply and the switch notice, not a third time here.
  const problem = error ?? (installPrompt || agent?.limit ? null : agent?.error);
  const feedback = (
    <>
      <RevealList>{pendingInputs}</RevealList>
      {problem && (
        <p role="alert" className="pb-2 text-xs text-destructive">
          {problem}
        </p>
      )}
    </>
  );
  // The turn has said something, so the avatar is beside that bubble.
  const answering = conversation.items.some(
    (item) => item.kind === "assistant" && item.turnId === agent?.turnId,
  );
  const waitingFor = !active
    ? undefined
    : agent.status !== "needs_input"
      ? undefined
      : agent.pending.some((pending) => pending.kind === "approval")
        ? "Waiting for your approval"
        : "Waiting for your input";
  const needsYou = !!agent?.pending.length;
  // The phone keeps its sub-agents with the prompts, which scroll, so a long list never pushes the
  // composer out of a short screen.
  const docked = (!!active && !landing) || (!compact && pinnedAgents.length > 0);
  const pinnedSubAgents = (
    <PinnedSubAgents
      agents={pinnedAgents}
      open={subAgent}
      onOpen={(target) => setSubAgent(target)}
      onClose={() => setSubAgent(null)}
    />
  );
  // One block for what the chat is doing now: its working sub-agents, the turn's tasks and its
  // live line. It waits for the composer to reach the foot of the pane, so a first message moves
  // one thing.
  const statusDock = (
    <Reveal show={docked}>
      <div data-chat-dock-space className={compact ? "pb-3" : "pb-2"}>
        <div
          data-chat-dock
          // The phone keeps its tasks pill and status line as they are, on no surface of their own.
          className={compact ? undefined : "overflow-hidden rounded-ds-md bg-surface-raised"}
        >
          <Reveal show={!compact && pinnedAgents.length > 0}>{pinnedSubAgents}</Reveal>
          {active && !landing && (
            <div
              className={compact ? undefined : `py-ds-1 ${pinnedAgents.length ? "border-t" : ""}`}
            >
              <TurnStatusDock
                key={agent.turnId}
                plan={activeTurnPlan(conversation.turnStatus, agent.turnId)}
                tool={currentToolLabel(conversation.turnStatus, agent.turnId)}
                waiting={waitingFor}
                tasksOpen={tasksShut === agent.turnId ? false : undefined}
                onTasksOpen={(open) => setTasksShut(open ? null : agent.turnId)}
                startedAt={agent.turnStartedAt}
                compact={compact}
              />
            </div>
          )}
        </div>
      </div>
    </Reveal>
  );
  const prompts = (
    <>
      <Reveal show={compact && pinnedAgents.length > 0}>
        <div className="pb-2">{pinnedSubAgents}</div>
      </Reveal>
      {/* A plan that comes with the chat's history is there already; only a new one lands. */}
      <Reveal key={`plan:${conversation.ready}`} show={!active && !!latestPlan}>
        {latestPlan && (
          <div className="pb-2">
            <PlanProgress compact item={latestPlan} />
          </div>
        )}
      </Reveal>
      {canImplement && (
        <Button
          className="mb-2"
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
      {/* A limit notice below already offers the accounts to move to, so the request to connect
          one waits for it: two notices asking for different things fill a phone between them. */}
      {agent && (
        <div className="pb-2 empty:hidden has-[+div:not(:empty)]:hidden">
          <AgentAccountPrompt
            agent={agent}
            canEdit={reachable}
            onInstallPrompt={setInstallPrompt}
          />
        </div>
      )}
      {agent && (
        <div className="pb-2 empty:hidden">
          <AgentLimitPrompt agent={agent} canEdit={reachable} />
        </div>
      )}
      {/* A question sits on the composer, below any notice, with what the turn is doing and what
          is queued above it. */}
      {needsYou && statusDock}
      {needsYou && <div ref={setQueueHost} className="empty:hidden" />}
      {feedback}
    </>
  );
  const composer = agent && (
    <AgentComposer
      key={agent.id}
      agent={agent}
      connected={!!connected && !busy}
      reachable={reachable}
      // The draft is kept on this device, so typing goes on while the machine reconnects and while
      // a workspace change (a resize, a new tab) is saving; only sending waits, through `connected`.
      writable={!busy}
      onSend={latest}
      onInterrupt={interrupt}
      // The phone has no start screen, only the composer to say what a new chat is for.
      placeholder={
        agent.personalBot
          ? "Message @" + agent.personalBot.name
          : (start || compact) && fresh
            ? START_PLACEHOLDER
            : undefined
      }
      history={sent}
      queueHost={needsYou ? queueHost : null}
    />
  );
  const forkReady = connected && !busy && !!agent && canFork(agent);
  // A quick workspace save leaves the fork button in place, unusable, rather than hiding it.
  const forkShown = useShownThroughQuickSave(forkReady);
  // Stable while its inputs are, so a turn whose rows did not change skips rendering.
  const renderRow = useCallback(
    (item: TimelineEntry) => {
      if (footers.hidden.has(item.id) || pinnedRows.get(item.id)?.length === 0) return null;
      const spot = spots?.get(item.id);
      const message = item.kind === "user" || item.kind === "assistant";
      const row = (
        <div
          key={item.id}
          data-message-id={item.id}
          data-message-position={item.position}
          data-user-message={item.kind === "user" ? item.id : undefined}
          tabIndex={item.kind === "user" ? -1 : undefined}
          className={cn(
            "outline-none",
            // What is not a bubble (a plan, a card, a notice) lines up with the bubbles' left edge.
            spot && !message && [AVATAR_COLUMN, spot.first ? "mt-ds-4" : "mt-ds-1"],
          )}
        >
          <TimelineItem
            item={item}
            spot={message ? spot : undefined}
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
            files={replies.has(item.id) ? edited.get(item.turnId) : undefined}
          />
        </div>
      );
      return spot?.divider ? (
        <Fragment key={item.id}>
          <TimeDivider at={spot.divider} first={!!spot.opens} />
          {row}
        </Fragment>
      ) : (
        row
      );
    },
    [
      footers,
      pinnedRows,
      spots,
      active,
      agent,
      forkShown,
      forkReady,
      replies,
      latestReply,
      forkFrom,
      edited,
    ],
  );
  const timeline = (
    <>
      {view.map((item) => {
        if (!item.activity) return renderRow(item);
        const spot = spots?.get(foldKey(item.id));
        const activity = (
          <TurnActivity
            key={item.id}
            item={item}
            history={conversation.history}
            rows={item.activity}
            duration={footers.durations.get(item.id)}
            interrupted={footers.interrupted.has(item.id)}
            spot={spot}
            renderRow={renderRow}
          />
        );
        return spot?.divider ? (
          <Fragment key={item.id}>
            <TimeDivider at={spot.divider} first={!!spot.opens} />
            {activity}
          </Fragment>
        ) : (
          activity
        );
      })}
      {outgoing && (
        <article
          data-pending-prompt={pendingId}
          aria-label="Sending message"
          aria-busy="true"
          className={cn(
            !bot &&
              "mobile-user-bubble ml-auto w-fit max-w-[90%] rounded-2xl bg-raised-fill px-4 py-3 opacity-70",
          )}
        >
          {bot ? (
            <SendingBubble
              text={outgoing.message}
              files={outgoing.attachments.map((file) => file.name)}
            />
          ) : (
            <>
              {!!outgoing.attachments.length && (
                <p className="truncate text-xs text-muted-foreground">
                  {outgoing.attachments.map((file) => file.name).join(", ")}
                </p>
              )}
              <div className="chat-markdown break-words">
                <p className="whitespace-pre-wrap">{outgoing.message}</p>
              </div>
            </>
          )}
        </article>
      )}
      {bot && (outgoing || (agent?.status === "working" && !answering)) && (
        // Decorative: the status above the composer says what the turn is doing.
        <BubbleWorking
          aria-hidden="true"
          // Right after you send, it arrives once your message has (SendingBubble).
          arriveAfter={outgoing ? duration("base") : undefined}
          avatar={bot.avatar(true)}
          status={
            agent?.status === "working"
              ? currentToolLabel(conversation.turnStatus, agent.turnId)
              : undefined
          }
        />
      )}
    </>
  );
  return (
    <PageBesideContext value={pageBesideContext}>
      <SubAgentViewContext value={agent?.controls?.childHistory ? setSubAgent : null}>
        <PinnedRowsContext value={pinnedRows}>
          <SubAgentStepsContext value={subAgentSteps}>
            <div ref={root} className="chat-with-sub-agent relative flex min-h-0 min-w-0 flex-1">
              <div
                // A size container, so the composer can size its text box to the pane, not the window.
                className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${compact ? "" : "agent-conversation"}`}
                aria-label="Agent conversation"
              >
                <div
                  // Beside a composer that fills a very short pane, the messages keep a window to scroll.
                  className={`chat-timeline-shell relative flex flex-1 ${compact || fresh ? "min-h-0" : "min-h-12"}`}
                >
                  {agentHeader && <FloatingAgentHeader>{agentHeader}</FloatingAgentHeader>}
                  {/* Messages fade out at the pane's top and above the composer: over the short length on
                a phone, whose header already covers the top of the chat. */}
                  <EdgeFade
                    scroller={scroll}
                    size={compact ? "small" : "large"}
                    className="flex-1 bg-background"
                  >
                    <div
                      ref={scroll}
                      role="log"
                      aria-label="Chat timeline"
                      aria-live="off"
                      // Its own layer, so what is raised inside it (a bot's avatar over the toolbars, BubbleRow)
                      // stays under the fades.
                      className={`chat-scroll selectable relative isolate min-h-0 min-w-0 flex-1 overflow-y-auto ${compact ? "px-3" : "px-ds-6"} pt-4 pb-6 [overflow-anchor:none] ${HIDE_NATIVE_SCROLLBAR}`}
                      data-agent-log={agentHeader ? "" : undefined}
                      // Room for what floats there; a jump to a message stops below it too.
                      style={agentHeader ? UNDER_AGENT_HEADER : undefined}
                      tabIndex={0}
                      {...historyInput}
                      onScroll={onScroll}
                    >
                      <ChatBotContext value={bot ?? null}>
                        <ArrivalsContext value={arrivals}>
                          <div className="mx-auto max-w-chat space-y-5">
                            {canResume && agent && (
                              <ProviderSwitchNotice agent={agent} disabled={!connected || busy} />
                            )}
                            {agent?.nativeImport &&
                              agent.status === "starting" &&
                              !conversation.items.length &&
                              !conversation.loading && (
                                // A resumed session's history arrives once its CLI has loaded it, as one page.
                                <p
                                  className="py-6 text-center text-xs text-muted-foreground"
                                  role="status"
                                >
                                  Loading conversation…
                                </p>
                              )}
                            {(conversation.hasEarlier || slowLoad) && (
                              <div
                                className="h-5 text-center text-xs text-muted-foreground"
                                role="status"
                              >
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
                            {bot ? <div data-bubble-chat="">{timeline}</div> : timeline}
                            {(conversation.hasNewer ||
                              (conversation.behind !== null &&
                                conversation.loading === "newer")) && (
                              <div
                                className="h-5 text-center text-xs text-muted-foreground"
                                role="status"
                              >
                                {conversation.loading === "newer" ? "Loading newer messages…" : ""}
                              </div>
                            )}
                            {conversation.error?.direction === "newer" && (
                              <HistoryError
                                message={conversation.error.message}
                                onRetry={() => void conversation.load("newer")}
                              />
                            )}
                          </div>
                        </ArrivalsContext>
                      </ChatBotContext>
                    </div>
                  </EdgeFade>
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
                  <JumpToLatest show={!atBottom} label="Latest" onClick={latest} />
                </div>
                {start && agent && (fresh || landing) && (
                  <StartHeading provider={agent.provider} leaving={landing} />
                )}
                {fresh && welcome}
                {compact ? (
                  // The footer gives way before the chat's header does: the phone keeps the room under
                  // its floating header for the timeline (mobile.css), what is above the composer scrolls
                  // in the room that leaves, and the status and the composer stay whole. When even those
                  // are taller than the room, they scroll too, so nothing in the footer is cut off below
                  // the screen.
                  <div data-chat-footer className="flex min-h-0 shrink flex-col px-3 pb-3">
                    <div className="mx-auto flex min-h-0 w-full max-w-chat flex-col overflow-y-auto [&>:not([data-chat-prompts])]:shrink-0">
                      {/* A long list keeps to a third of the screen, so the chat stays in view. A question
                    may take all the room there is: it has to be answered. */}
                      <div
                        ref={promptsRef}
                        data-chat-prompts
                        className={`min-h-0 overflow-y-auto empty:hidden ${needsYou ? "" : "max-h-[35dvh]"}`}
                      >
                        {prompts}
                      </div>
                      {!needsYou && statusDock}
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
                    <div className="chat-prompts flex max-h-[max(calc(55cqh-8.5rem),3rem)] min-h-12 shrink overflow-y-auto px-ds-6 not-has-[>div>:not(:empty)]:hidden has-data-moving:min-h-0 has-[[data-pending-input]]:max-h-[max(calc(100cqh-11.5rem),3rem)]">
                      <div className="dock-aware-composer mx-auto h-fit w-full max-w-chat min-w-0">
                        {prompts}
                      </div>
                    </div>
                    <div
                      data-chat-footer
                      className="agent-composer-dock sticky bottom-0 z-10 shrink-0 bg-background px-ds-6 pb-3"
                    >
                      <div className="dock-aware-composer mx-auto max-w-chat">
                        {!needsYou && statusDock}
                        {composer}
                      </div>
                    </div>
                  </>
                )}
                {start && (
                  <StartSpace open={fresh} onClosed={() => setLanding(false)}>
                    {(fresh || landing) && start}
                  </StartSpace>
                )}
              </div>
              <SidePanelPresence>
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
                {pageBeside && sessionId && !subAgent && (
                  <PagePanel
                    key={pageBeside.id}
                    page={pageBeside}
                    onClose={() => setPageBeside(sessionId, null)}
                  />
                )}
                {changesOpen && agent && !subAgent && !pageBeside && (
                  <ChangesPanel
                    key={`changes:${sessionId}`}
                    agent={agent}
                    onClose={() => setChangesOpen(sessionId, false)}
                  />
                )}
              </SidePanelPresence>
            </div>
          </SubAgentStepsContext>
        </PinnedRowsContext>
      </SubAgentViewContext>
    </PageBesideContext>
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
 * first, so outstanding requests stay reachable.
 */
function useTimelineRows(items: AgentItem[], agent: AgentInfo | undefined) {
  const pending = agent?.pending;
  const connection = useContext(TerminalConnectionContext);
  const sessionId = agent?.id;
  // Which MCP tools have cards is asked once per tool; an answer re-derives the rows.
  const lookups = useCardLookups();
  useEffect(() => {
    if (sessionId) lookUpCards(connection, sessionId, items);
  }, [connection, sessionId, items]);
  return useMemo(() => {
    const waiting = new Set(
      pending?.flatMap((request) => (request.sourceItemId ? [request.sourceItemId] : [])),
    );
    return groupTurnActivity(
      activitySteps(timelineView(items), waiting, (item) => cardFor(connection, item)),
    );
    // `lookups` changes when a card lookup answers, which `cardFor` reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, pending, connection, lookups]);
}
