import { useContext } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp } from "lucide-react";
import { AskTaskBot } from "@/team/ask-task-bot";
import { Chat } from "@/agents/chat";
import { AgentStartedContext } from "@/agents/context";
import { Button } from "@/components/ui/button";
import { SidePanelSlotContext } from "@/components/ui/side-panel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PersonalTask } from "./work";
import { ReviewRequest } from "./task-responses";

export interface Selection {
  sessionId: string;
  pendingId?: string;
}

/** An open question stays attached to its request as others arrive or move.
 * Once answered, keep the original conversation handy for follow-ups. */
export function TaskDialog({
  task,
  rows,
  selection,
  select,
  canEdit,
  onClose,
}: {
  task: PersonalTask;
  rows: PersonalTask[];
  selection: Selection;
  select: (selection: Selection) => void;
  canEdit: boolean;
  onClose: () => void;
}) {
  const open = useContext(AgentStartedContext);
  const { agent, project, title } = task;
  const pending = agent.pending.find((p) => p.id === selection.pendingId);
  const requests = rows.flatMap((row) =>
    row.agent.pending.map((p) => ({ sessionId: row.agent.id, pendingId: p.id })),
  );
  const index = requests.findIndex((r) => r.pendingId === pending?.id && r.sessionId === agent.id);
  const previous = requests[index - 1],
    next = requests[index + 1];
  const ask = (
    <AskTaskBot
      key={agent.id}
      target={{ kind: "chat", projectId: agent.projectId, sessionId: agent.id }}
      title={title}
    />
  );
  const workspace = open && (
    <Button
      variant="ghost"
      size="md"
      aria-label="Open in workspace"
      onClick={() => {
        onClose();
        open(agent.id);
      }}
    >
      <span className="hidden sm:inline">Open in workspace</span>
      <ArrowUpRight />
    </Button>
  );
  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!visible) onClose();
      }}
    >
      <DialogContent
        size={pending ? "default" : "fullscreen"}
        className={
          pending
            ? "max-w-2xl gap-ds-4 bg-surface p-ds-5 text-fg-primary"
            : "h-[min(58rem,90dvh)] w-[min(62rem,calc(100vw-2rem))] gap-0 overflow-hidden bg-surface p-0 text-fg-primary max-sm:h-dvh max-sm:w-screen"
        }
        closeLabel="Close task"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {pending ? (
          <>
            <DialogHeader className="pr-12">
              <DialogTitle className="flex items-center gap-ds-2 text-ui">
                Needs you
                <span className="text-xs font-normal text-fg-secondary tabular-nums">
                  {index + 1} of {requests.length}
                </span>
                {requests.length > 1 && (
                  <span className="ml-auto flex gap-ds-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Previous request"
                      disabled={!previous}
                      onClick={() => previous && select(previous)}
                    >
                      <ChevronUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Next request"
                      disabled={!next}
                      onClick={() => next && select(next)}
                    >
                      <ChevronDown />
                    </Button>
                  </span>
                )}
              </DialogTitle>
              <DialogDescription className="wrap-anywhere">
                {project} / {title}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 overflow-y-auto">
              <ReviewRequest
                key={pending.id}
                sessionId={agent.id}
                pending={pending}
                canEdit={canEdit}
              />
            </div>
            <div className="flex flex-wrap items-center gap-ds-2">
              {ask}
              <Button
                className="ml-auto"
                variant="ghost"
                size="md"
                onClick={() => select({ sessionId: agent.id })}
              >
                Open chat
              </Button>
              {workspace}
            </div>
          </>
        ) : (
          <>
            <DialogHeader className="gap-ds-1 border-b py-ds-3 pr-14 pl-ds-5 max-sm:pt-[calc(var(--mobile-safe-top,0px)+8px)]">
              <div className="flex min-w-0 items-center gap-ds-2">
                <DialogTitle className="min-w-0 flex-1 truncate">{title}</DialogTitle>
                {ask}
                {workspace}
              </div>
              <DialogDescription className="flex gap-ds-3">
                <span className="min-w-0 truncate">{project}</span>
                <span className="shrink-0">{task.stage}</span>
              </DialogDescription>
            </DialogHeader>
            <div className="mobile-pane flex min-h-0 flex-1 flex-col">
              {/* A panel opened here has its header in the dialog, not in the page behind it. */}
              <SidePanelSlotContext value={null}>
                <Chat key={agent.id} sessionId={agent.id} canEdit={canEdit} />
              </SidePanelSlotContext>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
