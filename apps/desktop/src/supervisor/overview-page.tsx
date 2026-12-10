import { useContext, useEffect, useState } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SupervisorBoard } from "./board";
import { NeedsYouDialog } from "./needs-you-dialog";
import { OverviewList } from "./overview";
import { toggleReview, useNeedsYouRows, type ReviewState } from "./needs-you-rows";
import {
  ALL_WORKSPACES,
  OVERVIEW_VIEWS,
  OVERVIEW_VIEW_KEY,
  OVERVIEW_WORKSPACE_KEY,
  SUPERVISOR_OPEN_KEY,
  usePref,
} from "./overview-prefs";
import { OverviewToolbar } from "./overview-toolbar";
import { SupervisorButton, SupervisorQuickChat } from "./quick-chat";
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
  openSupervisor = 0,
  ...props
}: OverviewProps & {
  /** Raised to open the quick chat, as a notification from the Supervisor does. */
  openSupervisor?: number;
}) {
  const session = useSupervisor(props.workspace, props.connected);
  return <Overview {...props} session={session} openSupervisor={openSupervisor} />;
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
  openSupervisor = 0,
  onOpenSupervisor,
}: OverviewProps & {
  session: SupervisorSession;
  openSupervisor?: number;
  /** The phone's sheet; absent on a desktop, which has the quick chat. */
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
  // The review works through what waits oldest first, so it opens on "1 of N" and Next goes newer.
  const waiting = useNeedsYouRows(workspace);
  const reviewRows = [...waiting].reverse();
  const [review, setReview] = useState<ReviewState | null>(null);
  const onReview = (key: string) => setReview(toggleReview(review, reviewRows, key));
  // The quick chat: open or closed, as it was last left on this device.
  const [shown, setShown] = usePref(SUPERVISOR_OPEN_KEY, ["open", "closed"], "closed");
  const open = shown === "open";
  const setOpen = (next: boolean) => setShown(next ? "open" : "closed");
  useEffect(() => {
    if (openSupervisor) setShown("open");
    // Only a new request opens it; a remembered choice stands otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSupervisor]);
  const showSupervisor = () => {
    if (onOpenSupervisor) onOpenSupervisor();
    else setOpen(true);
    requestAnimationFrame(() => requestAnimationFrame(session.focusComposer));
  };
  // Asking opens the Supervisor with the chat in its message, ready for the rest.
  const ask: SupervisorSession["ask"] = (worker, quote) => {
    session.ask(worker, quote);
    showSupervisor();
  };
  return (
    <div data-overview-page="" className="relative flex h-full min-h-0 min-w-0 flex-col">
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
          now={now}
          reviewing={review?.key ?? null}
          onOpenAgent={onOpenAgent}
          onReview={onReview}
          canAsk={session.canAsk}
          onAsk={(worker) => ask(worker)}
        />
      )}
      {onOpenSupervisor ? (
        // Above the home indicator; the list leaves room at its end for it.
        <SupervisorButton
          open={false}
          count={waiting.length}
          working={session.working}
          onClick={onOpenSupervisor}
          className="fixed right-[max(16px,var(--mobile-safe-right))] bottom-[calc(var(--mobile-safe-bottom)+16px)]"
        />
      ) : (
        <SupervisorQuickChat
          workspace={workspace}
          connected={connected}
          session={session}
          open={open}
          onOpenChange={setOpen}
          count={waiting.length}
          onOpenAgent={onOpenAgent}
          onOpenProject={onOpenProject}
        />
      )}
      {!compact && (
        <NeedsYouDialog
          workspace={workspace}
          rows={reviewRows}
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
        />
      )}
    </div>
  );
}
