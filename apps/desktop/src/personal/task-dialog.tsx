import { useContext } from "react";
import { ArrowUpRight } from "lucide-react";
import { AskTaskBot } from "@/team/ask-task-bot";
import { Chat } from "@/agents/chat";
import { AgentStartedContext } from "@/agents/context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PersonalTask } from "./work";

/** Reuse the session's live composer and decision controls. No copy of its history or approvals. */
export function TaskDialog({
  task,
  canEdit,
  onClose,
}: {
  task: PersonalTask;
  canEdit: boolean;
  onClose: () => void;
}) {
  const open = useContext(AgentStartedContext);
  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!visible) onClose();
      }}
    >
      <DialogContent
        size="fullscreen"
        className="h-[min(58rem,90dvh)] w-[min(62rem,calc(100vw-2rem))] gap-0 overflow-hidden bg-background p-0 max-sm:h-dvh max-sm:w-screen"
        closeLabel="Close task"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader className="gap-1 border-b py-3 pr-14 pl-5">
          <div className="flex min-w-0 items-center gap-2">
            <DialogTitle className="min-w-0 flex-1 truncate">{task.title}</DialogTitle>
            <AskTaskBot
              key={task.agent.id}
              target={{ kind: "chat", projectId: task.agent.projectId, sessionId: task.agent.id }}
              title={task.title}
            />
            {open && (
              <Button
                variant="ghost"
                size="md"
                aria-label="Open in workspace"
                onClick={() => {
                  onClose();
                  open(task.agent.id);
                }}
              >
                <span className="hidden sm:inline">Open in workspace</span>
                <ArrowUpRight />
              </Button>
            )}
          </div>
          <DialogDescription className="flex gap-ds-3">
            <span className="min-w-0 truncate">{task.project}</span>
            <span className="shrink-0">{task.stage}</span>
          </DialogDescription>
        </DialogHeader>
        <Chat key={task.agent.id} sessionId={task.agent.id} canEdit={canEdit} />
      </DialogContent>
    </Dialog>
  );
}
