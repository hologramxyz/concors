import { useContext, useState } from "react";
import {
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  List,
  MessageSquarePlus,
  SquareKanban,
  Users,
} from "lucide-react";
import { agentProviderName, type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { useAgents } from "@/agents/context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { WorkScope } from "@/team/work-scope";
import { TeamHeader } from "@/team/parts";
import { useTeam } from "@/team/state";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { personalTasks, stages, taskSummary, type PersonalTask } from "./work";
import { TaskDialog } from "./task-dialog";
import { useBriefs } from "./use-briefs";
import { taskCardClass } from "@/team/task-card-class";

export interface PersonalWorkspace {
  workspace: WorkspaceSnapshot | null;
  canEdit: boolean;
  onStartChat: () => void;
}

const icons = {
  "Needs you": <CircleHelp className="size-ds-icon-sm text-status-warning-mark" />,
  Working: <CircleDashed className="size-ds-icon-sm text-fg-secondary" />,
  Done: <CheckCircle2 className="size-ds-icon-sm text-status-success-mark" />,
};

function nextStep({ agent, stage }: PersonalTask) {
  if (stage !== "Needs you") return null;
  if (agent.pending[0]?.kind === "approval") return "Review request";
  if (agent.status === "failed") return "Check error";
  if (agent.queuePaused && agent.queue?.length) return "Review queue";
  if (agent.status === "interrupted") return "Continue chat";
  return "Answer";
}

export function StartChat({ workspace, canEdit, onStartChat }: PersonalWorkspace) {
  return (
    <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-ds-2 p-ds-6 text-center">
      <MessageSquarePlus className="size-ds-icon-lg text-fg-tertiary" aria-hidden="true" />
      <h3 className="text-xl font-medium">
        {workspace ? "Start with a chat" : "Connect a machine to see your work"}
      </h3>
      <p className="max-w-80 text-ui text-fg-secondary">
        Your agent chats appear here automatically. When an agent needs a decision, open its task to
        reply. Only you can see this list.
      </p>
      {workspace && (
        <Button size="xl" className="mt-ds-2" disabled={!canEdit} onClick={onStartChat}>
          {workspace.projects.length ? "Start a chat" : "Open a workspace"}
        </Button>
      )}
    </div>
  );
}

export function PersonalTasks(props: PersonalWorkspace) {
  const { team, home, user, openSettings } = useTeam();
  const [selected, setSelected] = useState<string | null>(null);
  const compact = useContext(CompactLayoutContext);
  const [list, setList] = useState(compact);
  const now = useMinuteClock();
  const rows = personalTasks(useAgents(), props.workspace);
  const briefs = useBriefs(rows);
  const active = rows.find((row) => row.agent.id === selected);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<SquareKanban className="size-ds-icon-sm text-fg-secondary" />}
        title="Tasks"
        selector={<WorkScope page="tasks" />}
      >
        {user && !team && home.data && !props.workspace && (
          <Button size="md" variant="ghost" onClick={openSettings}>
            <Users />
            {home.data.invitations.length ? "See invitation" : "Create a team"}
          </Button>
        )}
        <div
          role="group"
          aria-label="Personal task view"
          className="flex rounded-ds-md bg-(--ds-segmented-track) p-0.5"
        >
          {[false, true].map((isList) => (
            <Button
              key={String(isList)}
              size="sm"
              variant="ghost"
              aria-pressed={list === isList}
              onClick={() => setList(isList)}
              className={cn(
                list === isList
                  ? "bg-(--ds-segmented-thumb) text-(--ds-segmented-thumb-ink) hover:bg-(--ds-segmented-thumb)"
                  : "text-fg-secondary hover:text-fg-primary",
              )}
            >
              {isList ? (
                <>
                  <List />
                  List
                </>
              ) : (
                <>
                  <SquareKanban />
                  Board
                </>
              )}
            </Button>
          ))}
        </div>
      </TeamHeader>
      {!rows.length ? (
        <StartChat {...props} />
      ) : (
        // Full width inside the page gutters, as the team board; columns sit the board gap apart.
        <div
          className={cn(
            "min-h-0 flex-1 overflow-auto px-ds-gutter py-ds-group",
            list ? "space-y-ds-group" : "flex gap-ds-board-gap",
          )}
        >
          {stages.map((stage) => {
            const tasks = rows.filter((t) => t.stage === stage);
            if (list && !tasks.length) return null;
            return (
              <section
                key={stage}
                aria-label={stage}
                className={cn(!list && "flex min-w-ds-board-column flex-1 flex-col")}
              >
                <h3 className="mb-ds-1 flex h-[32px] shrink-0 items-center gap-ds-2 px-ds-2 text-ui font-medium">
                  {icons[stage]}
                  <span className="truncate">{stage}</span>
                  <span className="font-normal text-fg-secondary tabular-nums">{tasks.length}</span>
                </h3>
                <div
                  className={
                    list ? "space-y-px" : "min-h-0 space-y-ds-2 overflow-y-auto px-px pb-ds-3"
                  }
                >
                  {!tasks.length && (
                    <p className="px-ds-2 py-ds-2 text-xs text-fg-secondary">
                      {stage === "Needs you"
                        ? "You’re all caught up."
                        : stage === "Working"
                          ? "No active chats."
                          : "Finished chats will appear here."}
                    </p>
                  )}
                  {tasks.map((task) => {
                    const { agent, project, title } = task;
                    const summary = taskSummary(agent, briefs?.get(agent.id));
                    const action = nextStep(task);
                    return (
                      <button
                        type="button"
                        key={agent.id}
                        onClick={() => setSelected(agent.id)}
                        className={cn(
                          taskCardClass({ list }),
                          "flex w-full flex-col gap-ds-2 p-ds-3 text-left text-ui outline-none focus-visible:ring-1 focus-visible:ring-focus",
                        )}
                      >
                        <span className="flex w-full items-center gap-ds-2 text-xs text-fg-secondary">
                          <span className="min-w-0 flex-1 truncate">
                            <span className="mr-ds-3">{project}</span>
                            {agent.providerLabel ?? agentProviderName(agent.provider)}
                          </span>
                          <time dateTime={agent.updatedAt}>{shortAge(agent.updatedAt, now)}</time>
                        </span>
                        <span className="line-clamp-2 font-medium wrap-anywhere">{title}</span>
                        {summary && summary !== title && (
                          <span
                            className={cn(
                              "wrap-anywhere text-fg-secondary",
                              list ? "line-clamp-1" : "line-clamp-3",
                            )}
                          >
                            {summary}
                          </span>
                        )}
                        {action && (
                          <span className="self-start rounded-ds-pill bg-attention px-ds-2 py-ds-1 text-xs font-medium text-on-attention">
                            {action}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {active && (
        <TaskDialog task={active} canEdit={props.canEdit} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
