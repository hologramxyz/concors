import { useState } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { BotIcon } from "./bot-icon";
import { SupervisorActions } from "./actions";
import { SupervisorBoard } from "./board";
import { NeedsYouDialog } from "./bot-header";

import { toggleReview, useNeedsYouRows, type ReviewState } from "./needs-you-rows";
import { SupervisorChat } from "./supervisor-chat";
import { useSupervisor, type SupervisorSession } from "./use-supervisor";
import { useBoard } from "./use-overview";

/**
 * The app's main page: every chat's work at a glance, and the Supervisor beside it to ask about
 * any of it. A Needs you item answers in place or opens the review dialog; asking about one puts
 * its chat in the Supervisor's message.
 */
export function OverviewPage({
  workspace,
  connected,
  onOpenAgent,
  onOpenProject,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  onOpenAgent: (id: string) => void;
  onOpenProject: (projectId: string) => void;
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
  const reviewRows = [...useNeedsYouRows(workspace)].reverse();
  const [review, setReview] = useState<ReviewState | null>(null);
  const ask: typeof session.ask = (worker, quote) => {
    session.ask(worker, quote);
    requestAnimationFrame(session.focusComposer);
  };
  return (
    <div data-overview-page="" className="flex h-full min-h-0 min-w-0">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SupervisorBoard
          workspace={workspace}
          board={board}
          onOpenAgent={onOpenAgent}
          onReview={(key) => setReview(toggleReview(review, reviewRows, key))}
          canAsk={session.canAsk}
          onAsk={(worker) => ask(worker)}
          onAskSupervisor={() => requestAnimationFrame(session.focusComposer)}
        />
      </div>
      <aside aria-label="Supervisor" className="flex w-[400px] min-w-0 shrink-0 flex-col border-l">
        <SupervisorHeader workspace={workspace} session={session} />
        <SupervisorChat
          workspace={workspace}
          connected={connected}
          session={session}
          onOpenAgent={onOpenAgent}
          onOpenProject={onOpenProject}
        />
      </aside>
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

/** The Supervisor's avatar and name over its chat, with its menu at the right. */
export function SupervisorHeader({
  workspace,
  session,
  children,
}: {
  workspace: WorkspaceSnapshot | null;
  session: SupervisorSession;
  /** More controls at the right, after the menu. */
  children?: React.ReactNode;
}) {
  return (
    <div data-supervisor-header="" className="flex h-11 shrink-0 items-center gap-2 px-3">
      <BotIcon
        shape="supervisor"
        animate
        working={session.working}
        className="size-[20px] shrink-0 text-foreground"
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 truncate text-ui font-medium">Supervisor</span>
      <SupervisorActions workspace={workspace} />
      {children}
    </div>
  );
}
