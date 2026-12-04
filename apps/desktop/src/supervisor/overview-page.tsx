import { useEffect, useState } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { SupervisorBoard } from "./board";
import { NeedsYouDialog } from "./needs-you-dialog";
import { toggleReview, useNeedsYouRows, type ReviewState } from "./needs-you-rows";
import { SUPERVISOR_OPEN_KEY, usePref } from "./overview-prefs";
import { SupervisorQuickChat } from "./quick-chat";
import { useSupervisor } from "./use-supervisor";
import { useBoard } from "./use-overview";

/**
 * The app's main page: every chat's work at a glance, and the Supervisor a click away in its quick
 * chat to ask about any of it. A Needs you item answers in place or opens the review dialog;
 * asking about one opens the quick chat with that chat in its message.
 */
export function OverviewPage({
  workspace,
  connected,
  onOpenAgent,
  onOpenProject,
  openSupervisor = 0,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  onOpenAgent: (id: string) => void;
  onOpenProject: (projectId: string) => void;
  /** Raised to open the quick chat, as a notification from the Supervisor does. */
  openSupervisor?: number;
}) {
  const session = useSupervisor(workspace, connected);
  const board = useBoard(workspace);
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  // The review works through what waits oldest first, so it opens on "1 of N" and Next goes newer.
  const waiting = useNeedsYouRows(workspace);
  const reviewRows = [...waiting].reverse();
  const [review, setReview] = useState<ReviewState | null>(null);
  // Open or closed, as it was last left on this device.
  const [shown, setShown] = usePref(SUPERVISOR_OPEN_KEY, ["open", "closed"], "closed");
  const open = shown === "open";
  const setOpen = (next: boolean) => setShown(next ? "open" : "closed");
  useEffect(() => {
    if (openSupervisor) setShown("open");
    // Only a new request opens it; a remembered choice stands otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSupervisor]);
  // Asking opens the quick chat with the chat in its message, ready for the rest.
  const focus = () => requestAnimationFrame(() => requestAnimationFrame(session.focusComposer));
  const ask: typeof session.ask = (worker, quote) => {
    session.ask(worker, quote);
    setOpen(true);
    focus();
  };
  return (
    <div data-overview-page="" className="relative flex h-full min-h-0 min-w-0 flex-col">
      <SupervisorBoard
        workspace={workspace}
        board={board}
        onOpenAgent={onOpenAgent}
        onReview={(key) => setReview(toggleReview(review, reviewRows, key))}
        canAsk={session.canAsk}
        onAsk={(worker) => ask(worker)}
        onAskSupervisor={() => {
          setOpen(true);
          focus();
        }}
      />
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
      <NeedsYouDialog
        workspace={workspace}
        rows={reviewRows}
        review={review}
        setReview={setReview}
        names={names}
        askLabel="Ask Supervisor"
        canAsk={session.canAsk}
        onAsk={ask}
        onOpenAgent={onOpenAgent}
      />
    </div>
  );
}
