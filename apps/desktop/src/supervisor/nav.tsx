import { useContext, useState } from "react";
import { Network, Plus } from "lucide-react";
import { SUPERVISOR_BOTS_CAPABILITY, type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { chatAgentStatus } from "@/agents/agent-status";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { FormDialog } from "@/workspace/form-dialog";
import { ProjectImage } from "@/workspace/project-image";
import { chatState } from "@/workspace/sidebar-rows";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { supervisorPane } from "./pane";
import { useSupervisorNeedsYou } from "./use-overview";

export function SupervisorNav({
  workspace,
  selected,
  onClick,
  botId = null,
  count,
}: {
  workspace: Pick<WorkspaceSnapshot, "supervisor" | "bots"> | null;
  selected: boolean;
  onClick: () => void;
  /** A bot's row; null is the original Supervisor's. */
  botId?: string | null;
  /** Its Needs you count, at the right as the Pull requests row shows its count. */
  count?: number | undefined;
}) {
  const sessionId = supervisorPane(workspace, botId)?.sessionId;
  const agent = useAgents().find((item) => item.id === sessionId);
  const bot = botId ? workspace?.bots?.find((item) => item.id === botId) : undefined;
  const name = bot?.name ?? "Supervisor";
  // Its chat is in no workspace, so this row is where it shows what a chat's row would: a
  // question or failure, a finish not yet read, or a reply still coming.
  const state = agent && chatState(agent);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={name}
      aria-current={selected ? "page" : undefined}
      data-bot-id={botId ?? undefined}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-2 text-ui hover:bg-sidebar-accent/70",
        selected
          ? "bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent"
          : "text-muted-foreground",
      )}
    >
      {bot ? (
        <ProjectImage source={null} isGit name={bot.name} size={16} />
      ) : (
        <Network className="size-4 shrink-0" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1 truncate text-left">{name}</span>
      {agent && (state === "attention" || state === "done" || state === "working") && (
        <span
          role="img"
          aria-label={`Agent status: ${chatAgentStatus(agent).status}`}
          data-row-state={state}
          className="flex size-4 shrink-0 items-center justify-center"
        >
          {state === "working" ? (
            <AgentLoadingIcon className="size-3.5" />
          ) : (
            <SidebarDot dot={state} />
          )}
        </span>
      )}
      {!!count && (
        <span className="text-xs tabular-nums" aria-label={`${count} need you`}>
          {count}
        </span>
      )}
    </button>
  );
}

/**
 * The sidebar's Supervisors: the original first, then each bot, each with its Needs you count,
 * and a "+" at the end to create another, as Workspaces has one to add a workspace.
 */
export function SupervisorBotsNav({
  workspace,
  selected,
  onOpen,
}: {
  workspace: WorkspaceSnapshot | null;
  /** The bot whose page is showing (null for the original), or undefined on any other page. */
  selected: string | null | undefined;
  onOpen: (botId: string | null) => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const counts = useSupervisorNeedsYou(workspace);
  const [creating, setCreating] = useState(false);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_BOTS_CAPABILITY);
  return (
    <>
      <SupervisorNav
        workspace={workspace}
        selected={selected === null}
        onClick={() => onOpen(null)}
        count={workspace?.supervisor ? counts.get(workspace.supervisor.id) : undefined}
      />
      {(workspace?.bots ?? []).map((bot) => (
        <SupervisorNav
          key={bot.id}
          workspace={workspace}
          botId={bot.id}
          selected={selected === bot.id}
          onClick={() => onOpen(bot.id)}
          count={counts.get(bot.id)}
        />
      ))}
      {supported && (
        <div className="flex px-1">
          <SidebarTooltip content="New bot">
            <button
              type="button"
              aria-label="New bot"
              onClick={() => setCreating(true)}
              className="rounded-md p-1 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <Plus className="size-4" />
            </button>
          </SidebarTooltip>
        </div>
      )}
      {creating && connection && (
        <FormDialog
          title="New bot"
          fields={[
            { label: "Name", name: "name", placeholder: "Name", maxLength: 60 },
            { label: "Role", name: "role", placeholder: "Role", maxLength: 200 },
          ]}
          submitLabel="Create"
          canSubmit={(values) => !!values["name"]?.trim() && !!values["role"]?.trim()}
          onSubmit={async (values) => {
            const result = await connection.requestSupervisor(
              {
                kind: "create-bot",
                name: values["name"]?.trim() ?? "",
                role: values["role"]?.trim() ?? "",
              },
              crypto.randomUUID(),
            );
            if (result.outcome.status === "error") throw new Error(result.outcome.message);
            const id = result.outcome.project?.id;
            if (id) onOpen(id);
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}
