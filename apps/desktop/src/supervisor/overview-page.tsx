import { useContext, useState } from "react";
import { ChatFrameContext } from "@/agents/chat-frame";
import { SupervisorActions } from "./actions";
import { useSupervisorIdentity } from "./supervisor-identity";
import { CustomizeSupervisorDialog, SupervisorFigure } from "./supervisor-look";
import { NeedsYouLabel } from "./nav";
import { SupervisorChat } from "./supervisor-chat";
import { OpenOverviewContext } from "./open-overview";
import { useStatusOnOpen } from "./use-status-on-open";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { CompactLayoutContext, PaneVisibilityContext } from "@/components/compact-layout";
import { SupervisorBoard } from "./board";
import { NeedsYouDialog } from "./needs-you-dialog";
import { OverviewList } from "./overview";
import { toggleReview, useNeedsYouRows, type ReviewState } from "./needs-you-rows";
import { reviewKey } from "./overview-model";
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
  const supervisorName = useSupervisorIdentity().name;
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
  // The review works through what waits oldest first, so it opens on "1 of N" and Next goes newer.
  const waiting = useNeedsYouRows(workspace);
  const reviewRows = [...waiting].reverse();
  const [review, setReview] = useState<ReviewState | null>(null);
  const onReview = (key: string) => setReview(toggleReview(review, reviewRows, key));
  // The Supervisor's label opens the dialog on the first waiting item.
  const firstWaiting = reviewRows[0];
  // Only a new request opens it, once.
  const [handled, setHandled] = useState(needsYouRequest);
  if (handled !== needsYouRequest) {
    setHandled(needsYouRequest);
    if (firstWaiting) setReview(toggleReview(null, reviewRows, reviewKey(firstWaiting)));
  }
  const openFirst = () => {
    if (firstWaiting) setReview(toggleReview(null, reviewRows, reviewKey(firstWaiting)));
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
      rows={reviewRows}
      review={review}
      setReview={setReview}
      names={names}
      now={now}
      supervisorName={supervisorName}
      canAsk={session.canAsk}
      onSend={async (worker, text) => {
        // Sent, the Supervisor opens on its answer; busy, on its composer holding the words.
        await session.send(worker, text);
        showSupervisor();
      }}
      onOpenAgent={onOpenAgent}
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
    </>
  );
}

/**
 * The Supervisor's page in the main area: its avatar large at the top, its name, and what needs
 * the person as the same "Needs you N" label as its sidebar row; then its conversation, and its
 * composer at the foot. Chat cards under its messages answer as they do anywhere.
 */
function SupervisorMain({
  hidden,
  onShowOverview,
  workspace,
  connected,
  session,
  count,
  onNeedsYou,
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
  onOpenAgent: (id: string) => void;
  onOpenProject: (projectId: string) => void;
}) {
  // Opening it shows what changed since the person last looked, once.
  useStatusOnOpen(!hidden);
  const { name } = useSupervisorIdentity();
  const [customizing, setCustomizing] = useState(false);
  // Where the chat puts its message list's button: at the page's top right, before its menu.
  const [messageList, setMessageList] = useState<HTMLSpanElement | null>(null);
  return (
    <div
      data-supervisor-main=""
      hidden={hidden}
      role="region"
      aria-label="Supervisor"
      className="relative flex h-full min-h-0 min-w-0 flex-col"
    >
      <div className="absolute top-2 right-2 z-10 flex items-center gap-0.5">
        <span ref={setMessageList} data-message-list-slot="" className="contents" />
        <SupervisorActions workspace={workspace} />
      </div>
      <header
        data-supervisor-header=""
        className="flex shrink-0 flex-col items-center gap-1.5 px-4 pt-8 pb-3"
      >
        {/* Its avatar, large, is where it is customized. */}
        <button
          type="button"
          aria-label={`Customize ${name}`}
          data-supervisor-customize=""
          onClick={() => setCustomizing(true)}
          className="flex size-16 items-center justify-center rounded-full outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SupervisorFigure
            size={56}
            working={session.working}
            className="size-12 text-foreground"
          />
        </button>
        <h1 className="text-ui font-medium">{name}</h1>
        {count > 0 && <NeedsYouLabel count={count} onClick={onNeedsYou} />}
      </header>
      {customizing && <CustomizeSupervisorDialog onClose={() => setCustomizing(false)} />}
      <div className="relative mx-auto flex min-h-0 w-full max-w-[760px] flex-1 flex-col">
        {/* Under the header, the timeline fades in, as the chat's does into its composer, so items
            never meet the header with a hard edge. */}
        <div
          aria-hidden="true"
          data-supervisor-top-fade=""
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[24px] bg-linear-to-b from-background to-transparent"
        />
        <PaneVisibilityContext value={!hidden}>
          <ChatFrameContext
            value={{ popup: true, messageList, page: { placeholder: `Message ${name}` } }}
          >
            <OpenOverviewContext value={onShowOverview ?? null}>
              <SupervisorChat
                workspace={workspace}
                connected={connected}
                session={session}
                onOpenAgent={onOpenAgent}
                onOpenProject={onOpenProject}
              />
            </OpenOverviewContext>
          </ChatFrameContext>
        </PaneVisibilityContext>
      </div>
    </div>
  );
}
