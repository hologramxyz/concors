import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChatFrameContext } from "@/agents/chat-frame";
import { SupervisorActions } from "./actions";
import { NeedsYouLabel } from "./nav";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { canSaveSupervisorLook, useSupervisorName } from "./supervisor-identity";
import { CustomizeSupervisorDialog, SupervisorMark } from "./supervisor-look";
import { SupervisorTurnContext, type SupervisorTurn } from "./bot-turn-state";
import { SupervisorChat } from "./supervisor-chat";
import { OpenOverviewContext } from "./open-overview";
import { NeedsYouOrderContext, ReviewChatContext, SnoozedContext } from "./chat-cards";
import { useStatusOnOpen } from "./use-status-on-open";
import { SUPERVISOR_SNOOZE_CAPABILITY, type WorkspaceSnapshot } from "@concors/protocol";
import { UndoToast } from "@/components/undo-toast";
import { UNDO_MS } from "@/agents/deferred-delete";
import { SNOOZE_CHOICES, snoozeUntil, type SnoozeChoice } from "./snooze";
import { refreshSupervisorStatus, useSnoozed } from "./use-overview";
import { CompactLayoutContext, PaneVisibilityContext } from "@/components/compact-layout";
import { SupervisorBoard } from "./board";
import { PAGE_MARK, noteSupervisorRow } from "./needs-you-spot";
import { NeedsYouDialog } from "./needs-you-dialog";
import { OverviewList } from "./overview";
import { orderedRows, toggleReview, useNeedsYouRows, type ReviewState } from "./needs-you-rows";
import { reviewKey, severalWorkspaces, type OverviewRow } from "./overview-model";
import {
  ALL_WORKSPACES,
  OVERVIEW_VIEWS,
  OVERVIEW_VIEW_KEY,
  OVERVIEW_WORKSPACE_KEY,
  usePref,
} from "./overview-prefs";
import { OverviewToolbar } from "./overview-toolbar";
import { SupervisorButton } from "./quick-chat";
import { useSupervisor, type SupervisorSession } from "./use-supervisor";
import { useOverviewRows } from "./use-overview";
import { useFollowLiveWords } from "./live-words";

interface OverviewProps {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  onOpenAgent: (id: string) => void;
  onOpenProject: (projectId: string) => void;
}

/**
 * The app's main page on a desktop: every chat's work at a glance, and the Supervisor a click away
 * in its quick chat to ask about any of it.
 */
export function OverviewPage({
  page = "overview",
  onShowSupervisor,
  onShowOverview,
  needsYouRequest = 0,
  ...props
}: OverviewProps & {
  /** Brings Overview back from the Supervisor's page. */
  onShowOverview: () => void;
  /** Overview's List or Board, or the Supervisor's own page. */
  page?: "overview" | "supervisor";
  /** Brings up the Supervisor's page, as asking about a chat does. */
  onShowSupervisor: () => void;
  /** Raised to open the Needs you dialog on the first waiting item. */
  needsYouRequest?: number;
}) {
  const session = useSupervisor(props.workspace, props.connected);
  return (
    <Overview
      {...props}
      session={session}
      page={page}
      onShowSupervisor={onShowSupervisor}
      onShowOverview={onShowOverview}
      needsYouRequest={needsYouRequest}
    />
  );
}

/**
 * Overview, on a desktop or a phone. At the top, which workspaces it shows and, on a desktop, List
 * or Board, both kept on this device. A Needs you item answers in place or opens the review
 * dialog; asking about one opens the Supervisor with that chat in its message. On a phone the
 * Supervisor is a sheet the page opens (`onOpenSupervisor`), and Overview is a list only.
 */
export function Overview({
  workspace,
  connected,
  onOpenAgent,
  onOpenProject,
  session,
  page = "overview",
  onShowSupervisor,
  onShowOverview,
  needsYouRequest = 0,
  onOpenSupervisor,
}: OverviewProps & {
  onShowOverview?: (() => void) | undefined;
  session: SupervisorSession;
  page?: "overview" | "supervisor";
  /** A desktop's Supervisor page. */
  onShowSupervisor?: (() => void) | undefined;
  needsYouRequest?: number;
  /** The phone's sheet; absent on a desktop, which has the Supervisor's page. */
  onOpenSupervisor?: (() => void) | undefined;
}) {
  const compact = useContext(CompactLayoutContext);
  const { rows: all, now, warning, loading } = useOverviewRows(workspace);
  // What each working chat is doing right now, in its own live line's words.
  useFollowLiveWords();
  const workspaces = (workspace?.projects ?? []).map(({ id, name }) => ({ id, name }));
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  const [chosen, setFilter] = usePref(
    OVERVIEW_WORKSPACE_KEY,
    [ALL_WORKSPACES, ...workspaces.map((item) => item.id)],
    ALL_WORKSPACES,
  );
  // A workspace closed since it was chosen shows every workspace again.
  const filter = workspaces.some((item) => item.id === chosen) ? chosen : ALL_WORKSPACES;
  const [chosenView, setView] = usePref(OVERVIEW_VIEW_KEY, OVERVIEW_VIEWS, "list");
  const view = compact ? "list" : chosenView;
  const rows =
    filter === ALL_WORKSPACES ? all : all.filter((row) => row.agent.projectId === filter);
  // The review steps through what waits in the order of the list it was opened from; without
  // one, the List's own, newest first.
  const waiting = useNeedsYouRows(workspace);
  const reviewRows = waiting;
  const [review, setReview] = useState<ReviewState | null>(null);
  const dialogRows = orderedRows(reviewRows, review?.order);
  // The List's and the Board's Needs you items, as they show them.
  const listOrder = rows.filter((row) => row.group === "Needs you").map(reviewKey);
  const onReview = (key: string) => setReview(toggleReview(review, reviewRows, key, listOrder));
  const keyOf = (sessionId: string) => {
    const row = reviewRows.find((item) => item.agent.id === sessionId);
    return row ? [reviewKey(row)] : [];
  };
  // What each Needs you message on the Supervisor's page lists, so its pill follows the newest.
  const [messages, setMessages] = useState<
    ReadonlyMap<string, { at: string; sessions: readonly string[] }>
  >(new Map());
  const onMessageOrder = useCallback(
    (itemId: string, at: string, sessions: readonly string[] | null) =>
      setMessages((current) => {
        const known = current.get(itemId);
        if (!sessions) {
          if (!known) return current;
          const next = new Map(current);
          next.delete(itemId);
          return next;
        }
        if (known && known.at === at && known.sessions.join(" ") === sessions.join(" "))
          return current;
        return new Map(current).set(itemId, { at, sessions });
      }),
    [],
  );
  // On the Supervisor's page, the newest message still listing something that waits; anywhere
  // else, the List.
  const pageOrder = () => {
    if (page === "supervisor") {
      const newest = [...messages.values()]
        .map((message) => ({ ...message, keys: message.sessions.flatMap(keyOf) }))
        .filter((message) => message.keys.length)
        .sort((a, b) => b.at.localeCompare(a.at))[0];
      if (newest) return newest.keys;
    }
    return listOrder;
  };
  // The Supervisor's label and its sidebar count open the dialog on the first waiting item.
  const openFirst = () => {
    const order = pageOrder();
    const first = orderedRows(reviewRows, order)[0];
    if (first) setReview(toggleReview(null, reviewRows, reviewKey(first), order));
  };
  // Only a new request opens it, once.
  const [handled, setHandled] = useState(needsYouRequest);
  if (handled !== needsYouRequest) {
    setHandled(needsYouRequest);
    openFirst();
  }
  // A line of the Supervisor's Needs you message: the dialog on that chat's item, while it waits,
  // stepping through the message's chats in its order.
  const reviewChat = (sessionId: string, sessions: readonly string[]) => {
    const key = keyOf(sessionId)[0];
    if (key) setReview(toggleReview(null, reviewRows, key, sessions.flatMap(keyOf)));
    return !!key;
  };
  // Dismissing or snoozing an item, which the daemon keeps; then the app's toast with Undo, which
  // brings it back where it was.
  const connection = useContext(TerminalConnectionContext);
  const snoozable =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_SNOOZE_CAPABILITY);
  const [snoozeNotice, setSnoozeNotice] = useState<{
    said: string;
    undo?: () => void;
  } | null>(null);
  useEffect(() => {
    if (!snoozeNotice) return;
    const timer = setTimeout(() => setSnoozeNotice(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [snoozeNotice]);
  const dismiss = (row: OverviewRow, choice: SnoozeChoice) => {
    if (!connection) return;
    const sessionId = row.agent.id;
    const key = reviewKey(row);
    const snooze = (until: string | null, clear = false) =>
      connection
        .requestSupervisor(
          { kind: "snooze", sessionId, key, until, ...(clear ? { clear } : {}) },
          crypto.randomUUID(),
        )
        .then((result) => {
          if (result.outcome.status === "error") throw new Error(result.outcome.message);
          refreshSupervisorStatus();
        });
    const said = SNOOZE_CHOICES.find((item) => item.choice === choice)?.said ?? "Dismissed";
    void snooze(snoozeUntil(choice, new Date()))
      .then(() =>
        setSnoozeNotice({
          said,
          undo: () => {
            setSnoozeNotice(null);
            void snooze(null, true).catch(() => undefined);
          },
        }),
      )
      .catch((cause: unknown) =>
        setSnoozeNotice({
          said: `Couldn’t dismiss it. ${cause instanceof Error ? cause.message : ""}`.trim(),
        }),
      );
  };
  const showSupervisor = () => {
    if (onOpenSupervisor) onOpenSupervisor();
    else onShowSupervisor?.();
    requestAnimationFrame(() => requestAnimationFrame(session.focusComposer));
  };
  // Asking opens the Supervisor with the chat in its message, ready for the rest.
  const ask: SupervisorSession["ask"] = (worker, quote) => {
    session.ask(worker, quote);
    showSupervisor();
  };
  const dialog = !compact && (
    <NeedsYouDialog
      workspace={workspace}
      rows={dialogRows}
      // The page's items and the dialog's own: either can bring a second workspace on screen.
      several={severalWorkspaces([...rows, ...reviewRows])}
      review={review}
      setReview={setReview}
      names={names}
      now={now}
      canAsk={session.canAsk}
      onSend={async (worker, text) => {
        // Sent, the Supervisor opens on its answer; busy, on its composer holding the words.
        await session.send(worker, text);
        showSupervisor();
      }}
      onOpenAgent={onOpenAgent}
      onDismiss={snoozable ? dismiss : undefined}
    />
  );
  // The Supervisor's page stays mounted while Overview shows, as its chat keeps its place, its
  // draft and its live updates; it only counts as seen while it shows.
  const supervisorMain = !compact && (
    <SupervisorMain
      hidden={page !== "supervisor"}
      onShowOverview={onShowOverview}
      workspace={workspace}
      connected={connected}
      session={session}
      count={waiting.length}
      onNeedsYou={openFirst}
      onReviewChat={reviewChat}
      onMessageOrder={onMessageOrder}
      onOpenAgent={onOpenAgent}
      onOpenProject={onOpenProject}
    />
  );
  return (
    <>
      {supervisorMain}
      <div
        data-overview-page=""
        hidden={page === "supervisor" && !compact}
        className="relative flex h-full min-h-0 min-w-0 flex-col"
      >
        {/* The same in List and on Board, at the page's own side padding, so nothing above the
          content moves when the view changes. */}
        <div className={compact ? "shrink-0 px-3 pt-2" : "shrink-0 px-4 pt-3"}>
          <OverviewToolbar
            workspaces={workspaces}
            filter={filter}
            onFilter={setFilter}
            view={compact ? undefined : view}
            onView={compact ? undefined : setView}
          />
        </div>
        {view === "list" ? (
          <OverviewList
            workspace={workspace}
            rows={rows}
            loading={loading}
            warning={warning}
            now={now}
            compact={compact}
            reviewing={review?.key ?? null}
            onOpenAgent={onOpenAgent}
            canAsk={session.canAsk}
            onAsk={(worker) => ask(worker)}
            onReview={onReview}
          />
        ) : (
          <SupervisorBoard
            workspace={workspace}
            rows={rows}
            loading={loading}
            now={now}
            reviewing={review?.key ?? null}
            onOpenAgent={onOpenAgent}
            onReview={onReview}
            canAsk={session.canAsk}
            onAsk={(worker) => ask(worker)}
          />
        )}
        {onOpenSupervisor && (
          // Above the home indicator; the list leaves room at its end for it.
          <SupervisorButton
            open={false}
            count={waiting.length}
            working={session.working}
            onClick={onOpenSupervisor}
            className="fixed right-[max(16px,var(--mobile-safe-right))] bottom-[calc(var(--mobile-safe-bottom)+16px)]"
          />
        )}
      </div>
      {dialog}
      {snoozeNotice && (
        <UndoToast onUndo={snoozeNotice.undo} onClose={() => setSnoozeNotice(null)}>
          {snoozeNotice.said}
        </UndoToast>
      )}
    </>
  );
}

/**
 * The Supervisor's page in the main area: its conversation, with its avatar floating centred at
 * the top of the chat and its name under it, as in the prototype; under them what needs the person
 * as a "Needs you N" label. Its composer sits at the foot, and chat cards under its messages answer
 * as they do anywhere.
 */
function SupervisorMain({
  hidden,
  onShowOverview,
  workspace,
  connected,
  session,
  count,
  onNeedsYou,
  onReviewChat,
  onMessageOrder,
  onOpenAgent,
  onOpenProject,
}: {
  /** Overview shows instead; it stays mounted. */
  hidden: boolean;
  onShowOverview: (() => void) | undefined;
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  session: SupervisorSession;
  count: number;
  onNeedsYou: () => void;
  /** Opens the Needs you dialog on a chat's waiting item; false when it no longer waits. */
  onReviewChat: (sessionId: string, order: readonly string[]) => boolean;
  /** What each Needs you message lists, for the pill to follow the newest. */
  onMessageOrder: (itemId: string, at: string, sessions: readonly string[] | null) => void;
  onOpenAgent: (id: string) => void;
  onOpenProject: (projectId: string) => void;
}) {
  // Opening it shows what changed since the person last looked, once.
  useStatusOnOpen(!hidden);
  const snoozed = useSnoozed();
  // Where the chat puts its message list's button: at the page's top right, before its menu.
  const [messageList, setMessageList] = useState<HTMLSpanElement | null>(null);
  const name = useSupervisorName();
  const customizable = canSaveSupervisorLook(useContext(TerminalConnectionContext));
  const [customizing, setCustomizing] = useState(false);
  // What its own turn is doing, which its character acts (`SupervisorTurnContext`).
  const [turn, setTurn] = useState<SupervisorTurn | null>(null);
  const avatar = (
    <SupervisorMark
      size={PAGE_MARK}
      motion="idle"
      state={turn?.state}
      working={session.working}
      // Only Success lands; a state it settles out of must not end it early.
      onSettle={turn?.state === "success" ? turn.land : undefined}
      className="text-foreground"
    />
  );
  // The floating avatar's height: the room the chat leaves at its top, so its first message reads.
  const [floatHeight, setFloatHeight] = useState(0);
  return (
    <div
      data-supervisor-main=""
      hidden={hidden}
      role="region"
      aria-label="Supervisor"
      className="relative flex h-full min-h-0 min-w-0 flex-col"
    >
      {/* Above the floating title bar and the avatar's backing, which would otherwise take their
          clicks and cover them. */}
      <div className="absolute top-2 right-2 z-40 flex items-center gap-0.5">
        <span ref={setMessageList} data-message-list-slot="" className="contents" />
        <SupervisorActions workspace={workspace} />
      </div>
      <SupervisorFloat
        avatar={
          customizable ? (
            // Its avatar is where it is customized, where this machine's daemon keeps its look.
            <button
              type="button"
              aria-label={`Customize ${name}`}
              data-supervisor-customize=""
              onClick={() => setCustomizing(true)}
              className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {avatar}
            </button>
          ) : (
            avatar
          )
        }
        name={name}
        count={count}
        onNeedsYou={onNeedsYou}
        onHeight={setFloatHeight}
      />
      {customizing && <CustomizeSupervisorDialog onClose={() => setCustomizing(false)} />}
      <div className="mx-auto flex min-h-0 w-full max-w-[760px] flex-1 flex-col">
        <PaneVisibilityContext value={!hidden}>
          <ChatFrameContext
            value={{ popup: true, messageList, page: { placeholder: `Message ${name}` } }}
          >
            <SupervisorTurnContext value={setTurn}>
              <OpenOverviewContext value={onShowOverview ?? null}>
                <ReviewChatContext value={onReviewChat}>
                  <NeedsYouOrderContext value={onMessageOrder}>
                    <SnoozedContext value={snoozed}>
                      <SupervisorChat
                        workspace={workspace}
                        connected={connected}
                        session={session}
                        onOpenAgent={onOpenAgent}
                        onOpenProject={onOpenProject}
                        topInset={floatHeight}
                      />
                    </SnoozedContext>
                  </NeedsYouOrderContext>
                </ReviewChatContext>
              </OpenOverviewContext>
            </SupervisorTurnContext>
          </ChatFrameContext>
        </PaneVisibilityContext>
      </div>
    </div>
  );
}

/**
 * The Supervisor's avatar, floating centred at the top of its chat as in the prototype, with its
 * name in a small card under it and, when anything waits, the "Needs you N" label under that.
 * Across the chat's column it has a solid backing in the page's colour, down past the lowest of
 * the three, fading out below that, so messages scroll out of sight before they reach them.
 */
function SupervisorFloat({
  avatar,
  name,
  count,
  onNeedsYou,
  onHeight,
}: {
  /** Its character, or the button around it that customizes it. */
  avatar: ReactNode;
  name: string;
  count: number;
  onNeedsYou: () => void;
  /** Its height, for the room the chat leaves at its top. */
  onHeight: (height: number) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const fade = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    // The chat's first message starts under the fade as well.
    const measure = () => {
      onHeight(element.getBoundingClientRect().height + (fade.current?.offsetHeight ?? 0));
      // Where the Needs you popup opens, on this page and the others.
      noteSupervisorRow();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [onHeight]);
  return (
    <div
      ref={root}
      data-supervisor-header=""
      // Over the page's floating controls' row, so only the avatar's stack takes any clicks.
      className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center px-4 pt-2 pb-3"
    >
      {/* Over the chat's column only: the page's colour, solid from the top to below the lowest of
          the avatar, its name and the label, then fading out, so no message reads behind them. */}
      <div
        aria-hidden="true"
        data-supervisor-fade=""
        className="absolute inset-x-0 top-0 h-full px-[24px]"
      >
        <div
          data-supervisor-backing=""
          className="relative mx-auto h-full max-w-chat bg-background"
        >
          <div
            ref={fade}
            data-supervisor-fade-column=""
            className="absolute inset-x-0 top-full h-6 bg-linear-to-b from-background to-transparent"
          />
        </div>
      </div>
      <div
        // A toast drops below its name and avatar rather than cover them (see `UndoToast`).
        data-toast-clear=""
        className="pointer-events-auto relative flex max-w-full min-w-0 flex-col items-center gap-1.5"
      >
        {avatar}
        <div className="flex max-w-full min-w-0 flex-col items-center rounded-lg border bg-popover/60 px-3 py-1 text-popover-foreground shadow-md backdrop-blur-md">
          <h1 data-bot-name="" className="max-w-full truncate text-sm font-medium">
            {name}
          </h1>
        </div>
        {count > 0 && <NeedsYouLabel count={count} onClick={onNeedsYou} />}
      </div>
    </div>
  );
}
