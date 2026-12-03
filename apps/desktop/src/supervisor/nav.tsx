import { ListChecks } from "lucide-react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { chatAgentStatus } from "@/agents/agent-status";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { chatState } from "@/workspace/sidebar-rows";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { isMachineOwner, useTeamAccess } from "@/team/access";
import { supervisorPane } from "./pane";
import { useOverviewCount } from "./use-overview";

/**
 * What the Supervisor's own chat is doing, as a chat's row shows it: a question or failure, a
 * finish not yet read, or a reply still coming. Its chat is in no workspace, so Overview's row
 * (and the Supervisor panel's folded edge) is where it shows; the machine owner's alone.
 */
export function SupervisorMark({
  workspace,
}: {
  workspace: Pick<WorkspaceSnapshot, "supervisor"> | null;
}) {
  const sessionId = supervisorPane(workspace)?.sessionId;
  const agent = useAgents().find((item) => item.id === sessionId);
  const owner = isMachineOwner(useTeamAccess());
  const state = agent && chatState(agent);
  if (!owner || !agent || (state !== "attention" && state !== "done" && state !== "working"))
    return null;
  return (
    <span
      role="img"
      aria-label={`Supervisor: ${chatAgentStatus(agent).status}`}
      data-supervisor-state={state}
      className="flex size-4 shrink-0 items-center justify-center"
    >
      {state === "working" ? <AgentLoadingIcon className="size-3.5" /> : <SidebarDot dot={state} />}
    </span>
  );
}

/**
 * Overview's row, first in the sidebar: every session at a glance, with the Supervisor chat beside
 * it for the machine's owner. It carries the number of sessions that need you, or the done dot for
 * a finish nobody has opened.
 */
export function OverviewNav({
  workspace,
  selected,
  onClick,
}: {
  workspace: WorkspaceSnapshot | null;
  selected: boolean;
  onClick: () => void;
}) {
  const { blockers, unseen, label } = useOverviewCount(workspace);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={selected ? "page" : undefined}
      data-overview-nav=""
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-2 text-ui hover:bg-sidebar-accent/70",
        selected
          ? "bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent"
          : "text-muted-foreground",
      )}
    >
      <ListChecks className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 text-left">Overview</span>
      <SupervisorMark workspace={workspace} />
      {blockers > 0 ? (
        <span className="rounded-full bg-destructive px-1.5 text-[11px] leading-4 font-medium text-white tabular-nums">
          {blockers}
        </span>
      ) : (
        unseen && (
          <span className="flex size-4 shrink-0 items-center justify-center">
            <SidebarDot dot="done" />
          </span>
        )
      )}
    </button>
  );
}
