import { type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { chatAgentStatus } from "@/agents/agent-status";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { chatState } from "@/workspace/sidebar-rows";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { supervisorPane } from "./pane";
import { BotIcon } from "./bot-icon";
import { useNeedsYou } from "./use-overview";

/**
 * The Supervisor's sidebar row: its avatar and name, a dot or spinner for its own chat, and what
 * needs the person, counted at the right as the Pull requests row counts its own.
 */
export function SupervisorNav({
  workspace,
  selected,
  onClick,
  count,
  detail,
}: {
  workspace: Pick<WorkspaceSnapshot, "supervisor" | "bots"> | null;
  selected: boolean;
  onClick: () => void;
  /** Its Needs you count, the same number its header shows. */
  count?: number | undefined;
  /** A second line: its last message. One line when absent. */
  detail?: string | undefined;
}) {
  const sessionId = supervisorPane(workspace)?.sessionId;
  const agent = useAgents().find((item) => item.id === sessionId);
  const name = "Supervisor";
  // Its chat is in no workspace, so this row is where it shows what a chat's row would: a
  // question or failure, a finish not yet read, or a reply still coming. The selected row's page
  // already says what waits, in its header, so it shows no dot and no count; only the spinner.
  const state = agent && chatState(agent);
  const dot = !selected && (state === "attention" || state === "done");
  return (
    <div
      data-bot-row="supervisor"
      className={cn(
        "group/row flex items-start rounded-md hover:bg-sidebar-accent/70 has-[[aria-expanded=true]]:bg-sidebar-accent/70",
        selected &&
          "bg-sidebar-accent hover:bg-sidebar-accent has-[[aria-expanded=true]]:bg-sidebar-accent",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={name}
        aria-current={selected ? "page" : undefined}
        className={cn(
          "flex min-w-0 flex-1 flex-col rounded-md px-2 py-2 text-ui",
          selected ? "text-sidebar-foreground" : "text-muted-foreground",
        )}
      >
        <span className="flex w-full items-center gap-2">
          <BotIcon shape="supervisor" className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-left">{name}</span>
          {agent && (dot || state === "working") && (
            <span
              role="img"
              aria-label={`Agent status: ${chatAgentStatus(agent).status}`}
              data-row-state={state}
              className="flex size-4 shrink-0 items-center justify-center"
            >
              {state === "working" ? (
                <AgentLoadingIcon className="size-3.5" />
              ) : (
                <SidebarDot dot={state} failed={agent.status === "failed"} />
              )}
            </span>
          )}
          {!!count && !selected && (
            <span className="text-xs tabular-nums" aria-label={`${count} need you`}>
              {count}
            </span>
          )}
        </span>
        {detail && (
          // Under the name, past the icon and its gap.
          <span
            data-bot-detail
            className="block w-full truncate pl-6 text-left text-xs text-muted-foreground"
          >
            {detail}
          </span>
        )}
      </button>
    </div>
  );
}

/** The desktop sidebar's Supervisor row, counting everything that needs the person. */
export function SupervisorSidebarNav({
  workspace,
  selected,
  onOpen,
}: {
  workspace: WorkspaceSnapshot | null;
  selected: boolean;
  onOpen: () => void;
}) {
  const count = [...useNeedsYou(workspace).values()].reduce((sum, rows) => sum + rows.length, 0);
  return <SupervisorNav workspace={workspace} selected={selected} onClick={onOpen} count={count} />;
}
